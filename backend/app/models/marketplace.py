from pydantic import BaseModel, Field, ConfigDict
from typing import Optional, List
from datetime import datetime, timezone
from app.models.objectid import PyObjectId
from bson import ObjectId

class Product(BaseModel):
    id: Optional[PyObjectId] = Field(alias="_id", default=None)
    name: str
    category: str = Field(..., description="Seeds, Fertilizer, Equipment, Drone")
    price: float
    seller_name: str
    image_url: Optional[str] = None
    stock: int = 100
    created_at: datetime = Field(default_factory=datetime.utcnow)

    model_config = ConfigDict(
        populate_by_name=True,
        arbitrary_types_allowed=True,
        json_encoders={ObjectId: str}
    )

class CropListing(BaseModel):
    id: Optional[PyObjectId] = Field(alias="_id", default=None)
    farmer_id: Optional[str] = None
    crop_name: str
    quantity_tons: float
    asking_price_per_ton: float
    location: str
    status: str = "Active" # Active, Sold
    created_at: datetime = Field(default_factory=datetime.utcnow)

    model_config = ConfigDict(
        populate_by_name=True,
        arbitrary_types_allowed=True,
        json_encoders={ObjectId: str}
    )

class Bid(BaseModel):
    id: Optional[PyObjectId] = Field(alias="_id", default=None)
    listing_id: str
    buyer_id: Optional[str] = None
    bid_amount_per_ton: float
    message: Optional[str] = None
    status: str = "Pending" # Pending, Accepted, Rejected
    created_at: datetime = Field(default_factory=datetime.utcnow)

    model_config = ConfigDict(
        populate_by_name=True,
        arbitrary_types_allowed=True,
        json_encoders={ObjectId: str}
    )

class ProductReview(BaseModel):
    id: Optional[PyObjectId] = Field(alias="_id", default=None)
    product_id: Optional[str] = None
    user_id: Optional[str] = None
    user_name: Optional[str] = None
    rating: int = Field(..., ge=1, le=5)
    title: Optional[str] = None
    comment: str
    photos: List[str] = []
    variant_label: Optional[str] = None
    helpful_count: int = 0
    helpful_voter_ids: List[str] = []
    moderation_status: str = "published"
    seller_reply: Optional[str] = None
    seller_replied_at: Optional[datetime] = None
    edited_at: Optional[datetime] = None
    verified_purchase: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    model_config = ConfigDict(
        populate_by_name=True,
        arbitrary_types_allowed=True,
        json_encoders={ObjectId: str}
    )


class CartItemPayload(BaseModel):
    product_id: str
    variant_id: Optional[str] = None
    quantity: int = Field(default=1, ge=1, le=500)
    purchase_mode: str = "onetime"
    save_for_later: bool = False


class CartMergePayload(BaseModel):
    items: List[CartItemPayload] = []


class CartItemUpdatePayload(BaseModel):
    quantity: Optional[int] = Field(default=None, ge=0, le=500)
    save_for_later: Optional[bool] = None
    purchase_mode: Optional[str] = None
    variant_id: Optional[str] = None


class ReviewReportPayload(BaseModel):
    reason: str = Field(..., min_length=3, max_length=120)
    details: Optional[str] = Field(default=None, max_length=400)
