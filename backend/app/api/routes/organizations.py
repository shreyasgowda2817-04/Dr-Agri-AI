from fastapi import APIRouter, Depends, HTTPException
from typing import List, Optional
from pydantic import BaseModel
from app.core.database import get_mongo_db
from app.api.dependencies import get_current_user, get_current_admin
from app.models.user import UserResponse
from app.models.mongo_models import MongoOrganization, MongoOrgMember

router = APIRouter()

class OrgCreateRequest(BaseModel):
    name: str
    org_type: str = "Farm"

class OrgMemberAddRequest(BaseModel):
    email: Optional[str] = None
    user_id: Optional[str] = None
    user_ids: Optional[List[str]] = None
    role: str = "worker" # owner, manager, worker

class OrgMemberResponse(BaseModel):
    id: str
    name: str
    email: str
    org_role: str

class OrganizationResponse(BaseModel):
    id: str
    name: str
    org_type: str
    member_count: int
    my_role: str

@router.get("/my-orgs", response_model=List[OrganizationResponse])
async def get_my_organizations(
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """List all organizations the current user belongs to."""
    pipeline = [
        {"$match": {"user_id": str(current_user.id)}},
        {"$lookup": {
            "from": "organizations",
            "localField": "org_id",
            "foreignField": "id",
            "as": "org"
        }},
        {"$unwind": "$org"}
    ]
    
    orgs_with_roles = await db["org_members"].aggregate(pipeline).to_list(length=100)
    
    response = []
    for r in orgs_with_roles:
        org = r.get("org", {})
        my_role = r.get("role", "")
        
        # Count total members
        count = await db["org_members"].count_documents({"org_id": org.get("id")})
        
        response.append({
            "id": org.get("id"),
            "name": org.get("name"),
            "org_type": org.get("org_type"),
            "member_count": count,
            "my_role": my_role
        })
    return response

@router.get("", response_model=List[OrganizationResponse])
async def get_all_organizations(
    current_admin: UserResponse = Depends(get_current_admin),
    db = Depends(get_mongo_db)
):
    """Admin route to list all organizations."""
    orgs = await db["organizations"].find().to_list(length=1000)
    response = []
    for org in orgs:
        count = await db["org_members"].count_documents({"org_id": org.get("id")})
        response.append({
            "id": org.get("id"),
            "name": org.get("name"),
            "org_type": org.get("org_type"),
            "member_count": count,
            "my_role": "admin"
        })
    return response

@router.post("")
async def create_organization(
    req: OrgCreateRequest,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Create a new organization and make current user the owner."""
    new_org = MongoOrganization(
        name=req.name,
        org_type=req.org_type
    )
    org_dict = new_org.model_dump()
    await db["organizations"].insert_one(org_dict)
    
    # Make creator the owner
    new_member = MongoOrgMember(
        org_id=org_dict["id"],
        user_id=str(current_user.id),
        role="owner"
    )
    await db["org_members"].insert_one(new_member.model_dump())
    if str(current_user.role).upper() in ["ADMIN", "SUPER_ADMIN"]:
        try:
            from app.api.routes.admin import record_admin_audit
            await record_admin_audit(db, current_user, "CREATE_FPO", "organization", org_dict["id"], {"name": req.name, "org_type": req.org_type})
        except Exception:
            pass
    return {
        "id": org_dict["id"],
        "name": req.name,
        "org_type": req.org_type,
        "member_count": 1,
        "my_role": "owner",
        "message": "Workspace created successfully",
    }

class OrgUpdateRequest(BaseModel):
    name: Optional[str] = None
    org_type: Optional[str] = None

@router.put("/{org_id}")
async def update_organization(
    org_id: str,
    req: OrgUpdateRequest,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Update an organization's details (owner or admin only)."""
    existing = await db["organizations"].find_one({"id": org_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Organization not found")

    if current_user.role not in ["ADMIN", "SUPER_ADMIN"]:
        membership = await db["org_members"].find_one({"org_id": org_id, "user_id": str(current_user.id)})
        if not membership or membership.get("role") != "owner":
            raise HTTPException(status_code=403, detail="Only workspace owners can update this organization")
        
    update_data = req.model_dump(exclude_unset=True)
    if update_data:
        await db["organizations"].update_one(
            {"id": org_id},
            {"$set": update_data}
        )
        if str(current_user.role).upper() in ["ADMIN", "SUPER_ADMIN"]:
            try:
                from app.api.routes.admin import record_admin_audit
                await record_admin_audit(db, current_user, "UPDATE_FPO", "organization", org_id, {"changes": update_data})
            except Exception:
                pass
    updated = await db["organizations"].find_one({"id": org_id})
    count = await db["org_members"].count_documents({"org_id": org_id})
    return {
        "id": org_id,
        "name": (updated or existing).get("name"),
        "org_type": (updated or existing).get("org_type"),
        "member_count": count,
        "my_role": "admin" if str(current_user.role).upper() in ["ADMIN", "SUPER_ADMIN"] else "owner",
        "message": "Organization updated successfully",
    }

@router.delete("/{org_id}")
async def delete_organization(
    org_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Delete an organization and all its members (owner or admin only)."""
    if current_user.role not in ["ADMIN", "SUPER_ADMIN"]:
        membership = await db["org_members"].find_one({"org_id": org_id, "user_id": str(current_user.id)})
        if not membership or membership.get("role") != "owner":
            raise HTTPException(status_code=403, detail="Only workspace owners can delete this organization")

    result = await db["organizations"].delete_one({"id": org_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Organization not found")
        
    await db["org_members"].delete_many({"org_id": org_id})
    if str(current_user.role).upper() in ["ADMIN", "SUPER_ADMIN"]:
        try:
            from app.api.routes.admin import record_admin_audit
            await record_admin_audit(db, current_user, "DELETE_FPO", "organization", org_id)
        except Exception:
            pass
    return {"message": "Organization deleted successfully"}

@router.get("/{org_id}/members", response_model=List[OrgMemberResponse])
async def get_org_members(
    org_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """List all members of an organization."""
    is_admin = str(current_user.role).upper() in ["ADMIN", "SUPER_ADMIN"]
    if not is_admin:
        check = await db["org_members"].find_one({"org_id": org_id, "user_id": str(current_user.id)})
        if not check:
            raise HTTPException(status_code=403, detail="Access denied")

    pipeline = [
        {"$match": {"org_id": org_id}},
        {"$lookup": {
            "from": "users",
            "localField": "user_id",
            "foreignField": "id",
            "as": "user"
        }},
        {"$unwind": "$user"}
    ]
    
    members = await db["org_members"].aggregate(pipeline).to_list(length=100)
    
    return [
        {"id": m.get("user", {}).get("id"), "name": m.get("user", {}).get("name"), "email": m.get("user", {}).get("email"), "org_role": m.get("role")}
        for m in members
    ]

@router.post("/{org_id}/members")
async def add_member_to_org(
    org_id: str,
    req: OrgMemberAddRequest,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Invite user(s) to the organization by email or user_id/user_ids."""
    is_admin = str(current_user.role).upper() in ["ADMIN", "SUPER_ADMIN"]
    if not is_admin:
        my_membership = await db["org_members"].find_one({"org_id": org_id, "user_id": str(current_user.id)})
        if not my_membership or my_membership.get("role") not in ["owner", "manager"]:
            raise HTTPException(status_code=403, detail="Only owners/managers can invite members")

    targets = []
    if req.email:
        t = await db["users"].find_one({"email": req.email.strip().lower()})
        if t:
            targets.append(t)
    elif req.user_id:
        t = await db["users"].find_one({"id": req.user_id})
        if t:
            targets.append(t)
    elif req.user_ids:
        for uid in req.user_ids:
            t = await db["users"].find_one({"id": uid})
            if t:
                targets.append(t)

    if not targets:
        raise HTTPException(status_code=404, detail="Target user not found on the platform")

    added_count = 0
    for target_user in targets:
        tid = str(target_user.get("id") or target_user.get("_id"))
        existing = await db["org_members"].find_one({"org_id": org_id, "user_id": tid})
        if existing:
            if len(targets) == 1:
                raise HTTPException(status_code=400, detail="User is already in this workspace")
            continue
        new_member = MongoOrgMember(org_id=org_id, user_id=tid, role=req.role)
        await db["org_members"].insert_one(new_member.model_dump())
        added_count += 1

    if is_admin and added_count > 0:
        try:
            from app.api.routes.admin import record_admin_audit
            await record_admin_audit(db, current_user, "ADD_FPO_MEMBER", "organization", org_id, {"added_count": added_count, "role": req.role})
        except Exception:
            pass

    return {"message": f"Added {added_count} member(s) successfully", "added_count": added_count}

@router.delete("/{org_id}/members/{user_id}")
async def remove_member_from_org(
    org_id: str,
    user_id: str,
    current_user: UserResponse = Depends(get_current_user),
    db = Depends(get_mongo_db)
):
    """Remove a user from an organization."""
    is_admin = str(current_user.role).upper() in ["ADMIN", "SUPER_ADMIN"]
    if not is_admin:
        my_membership = await db["org_members"].find_one({"org_id": org_id, "user_id": str(current_user.id)})
        if not my_membership or my_membership.get("role") != "owner":
            raise HTTPException(status_code=403, detail="Only owners can remove members")

    result = await db["org_members"].delete_one({"org_id": org_id, "user_id": user_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Member not found in organization")

    if is_admin:
        try:
            from app.api.routes.admin import record_admin_audit
            await record_admin_audit(db, current_user, "REMOVE_FPO_MEMBER", "organization", org_id, {"user_id": user_id})
        except Exception:
            pass
    return {"message": "Member removed successfully"}
