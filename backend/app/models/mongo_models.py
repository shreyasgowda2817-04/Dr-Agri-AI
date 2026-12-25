import uuid
import enum
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any, Union
from pydantic import BaseModel, Field, field_validator

def generate_uuid():
    return str(uuid.uuid4())

class UserRole(str, enum.Enum):
    FARMER = "FARMER"
    ADMIN = "ADMIN"
    AGRONOMY_EXPERT = "AGRONOMY_EXPERT"
    DELIVERY_PARTNER = "DELIVERY_PARTNER"
    WAREHOUSE_MANAGER = "WAREHOUSE_MANAGER"
    ADVERTISER = "ADVERTISER"
    NURSERY_MANAGER = "NURSERY_MANAGER"
    SELLER = "SELLER"
    SUPER_ADMIN = "SUPER_ADMIN"

class MongoUser(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    name: str
    email: str
    role: UserRole = UserRole.FARMER

    @field_validator("role", mode="before")
    @classmethod
    def normalize_role(cls, v):
        if isinstance(v, UserRole):
            return v
        if isinstance(v, str):
            v_upper = v.strip().upper()
            if v_upper in ["EXPERT", "AGRONOMY_EXPERT", "AGRONOMIST", "SPECIALIST"]:
                return UserRole.AGRONOMY_EXPERT
            if v_upper in ["ADMIN", "ADMINISTRATOR"]:
                return UserRole.ADMIN
            if v_upper in ["SUPER_ADMIN", "SUPERADMIN"]:
                return UserRole.SUPER_ADMIN
            if v_upper in ["SELLER", "VENDOR", "SUPPLIER"]:
                return UserRole.SELLER
            if v_upper in ["FARMER", "USER"]:
                return UserRole.FARMER
            try:
                return UserRole(v_upper)
            except ValueError:
                return UserRole.FARMER
        return v
    phone: Optional[str] = None
    location: Optional[str] = None
    password_hash: str
    is_onboarded: bool = False
    scan_count: int = 0
    tier: str = "basic"
    district: Optional[str] = None
    village: Optional[str] = None
    preferred_language: str = "en-US"
    avatar_url: Optional[str] = None
    farm_details: Optional[Dict[str, Any]] = None
    notifications: Optional[Dict[str, Any]] = None
    privacy_settings: Optional[Dict[str, Any]] = None
    passkeys: List[Dict[str, Any]] = []
    appearance: str = "system"
    is_active: bool = True
    is_guest: bool = False
    email_verified: bool = False
    two_factor_enabled: bool = False
    totp_secret: Optional[str] = None
    pending_totp_secret: Optional[str] = None
    last_totp_step: Optional[int] = None
    backup_codes_hashes: List[str] = []
    token_version: int = 0
    failed_login_attempts: int = 0
    locked_until: Optional[datetime] = None
    last_login_at: Optional[datetime] = None
    last_login_ip: Optional[str] = None
    password_updated_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoRefreshToken(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    token_hash: str
    family_id: str = Field(default_factory=generate_uuid)
    remember_me: bool = True
    expires_at: datetime
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    revoked: bool = False
    rotated_at: Optional[datetime] = None
    revoked_at: Optional[datetime] = None
    user_agent: Optional[str] = None
    ip_address: Optional[str] = None

class MongoOrganization(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    name: str
    org_type: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoOrgMember(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    org_id: str
    user_id: str
    role: str

class MongoExpense(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    farm_id: Optional[str] = None
    crop_name: Optional[str] = None
    season: Optional[str] = None
    category: str
    amount: float
    date: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    description: Optional[str] = None
    receipt_url: Optional[str] = None

class MongoRevenue(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    farm_id: Optional[str] = None
    crop_name: Optional[str] = None
    season: Optional[str] = None
    source: str
    amount: float
    date: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    description: Optional[str] = None

class MongoFarmPlot(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    name: str
    area_acres: float
    crop: str
    status: str = "Active"
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    soil_type: Optional[str] = None
    water_source: Optional[str] = None
    irrigation_type: Optional[str] = None
    description: Optional[str] = None
    boundary_points: Optional[List[List[float]]] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoCrop(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    farm_id: str
    user_id: str
    crop_name: str
    variety: Optional[str] = None
    planting_date: Optional[datetime] = None
    expected_harvest_date: Optional[datetime] = None
    crop_stage: Optional[str] = None
    area_acres: Optional[float] = None
    notes: Optional[str] = None
    images: Optional[List[str]] = None
    is_active: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoCoupon(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    code: str
    discount_percentage: float = 0.0
    discount_type: str = "percentage"  # percentage | flat
    discount_value: Optional[float] = None
    min_order_amount: float = 0.0
    max_discount_cap: Optional[float] = None
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None
    per_user_limit: Optional[int] = None
    applicable_categories: List[str] = []
    first_order_only: bool = False
    description: Optional[str] = None
    is_active: bool = True
    max_uses: Optional[int] = None
    uses_count: int = 0
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoOrder(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    order_ref: str
    items: List[Dict[str, Any]]
    subtotal: float = 0.0
    discount_applied: float = 0.0
    delivery_fee: float = 0.0
    gst_total: float = 0.0
    total_amount: float
    coupon_code: Optional[str] = None
    payment_method: str = "card"
    status: str = "completed"
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None
    shipping_address: Optional[str] = None
    idempotency_key: Optional[str] = None
    invoice_number: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoShipment(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    order_id: str
    status: str = "Pending"
    tracking_number: Optional[str] = None
    carrier: Optional[str] = None
    estimated_delivery: Optional[datetime] = None
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))



class MongoCropTask(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    crop_id: str
    farm_id: Optional[str] = None
    user_id: str
    task_type: str
    title: str
    description: Optional[str] = None
    scheduled_date: datetime
    is_completed: bool = False
    completed_at: Optional[datetime] = None
    ai_adjusted: bool = False
    reason: Optional[str] = None
    priority: str = "normal"  # high | normal | low
    recurrence: str = "none"  # none | daily | every_3_days | weekly
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoProduct(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    name: str
    category: str
    brand: Optional[str] = None
    sku: Optional[str] = None
    pack_size: Optional[str] = None
    unit: Optional[str] = None
    description: Optional[str] = None
    price: float
    mrp: Optional[float] = None
    original_price: Optional[float] = None
    gst_rate: float = 5.0
    hsn_code: Optional[str] = None
    target_diseases: Optional[List[str]] = None
    target_crops: Optional[List[str]] = None
    dosage_per_acre: Optional[str] = None
    usage_instructions: Optional[str] = None
    safety_precautions: Optional[str] = None
    return_policy_days: int = 7
    is_organic: bool = False
    is_featured: bool = False
    offer_tag: Optional[str] = None
    seller_id: Optional[str] = None
    seller_name: Optional[str] = None
    image_url: Optional[str] = None
    images: List[str] = []
    variants: List[Dict[str, Any]] = []
    specifications: List[Dict[str, str]] = []
    tier_pricing: List[Dict[str, Any]] = []
    stock_quantity: int = 100
    reserved_quantity: int = 0
    discount_percentage: float = 0.0
    average_rating: float = 0.0
    review_count: int = 0
    batch_number: Optional[str] = None
    expiry_date: Optional[str] = None
    moderation_status: str = "approved"
    rejection_reason: Optional[str] = None
    is_active: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoWarehouse(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    name: str
    location: str
    manager_id: Optional[str] = None
    type: str
    is_active: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoInventory(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    product_id: str
    warehouse_id: str
    quantity: int = 0
    low_stock_threshold: int = 50
    last_restocked: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoNurseryBatch(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    seed_type: str
    quantity: int
    growth_stage: str = "Sowing"
    health_status: str = "Pending"
    avg_humidity: int = 70
    avg_temperature: float = 25.0
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoWarehouseItem(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    product_id: Optional[str] = None
    seller_id: Optional[str] = None
    product_name: str
    category: str
    sku: Optional[str] = None
    batch_number: Optional[str] = None
    expiry_date: Optional[str] = None
    current_stock: int = 0
    reserved_stock: int = 0
    reorder_threshold: int = 10
    price_per_unit: Optional[float] = None
    warehouse_zone: str = "Zone A"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoInventoryLog(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    item_id: Optional[str] = None
    item_name: str
    action: str
    quantity_change: int = 0
    previous_stock: int = 0
    new_stock: int = 0
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoArticle(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    title: str
    content: str
    article_type: str = "News" # News, Scheme, Guide, Blog
    author_id: str
    is_published: bool = False
    image_url: Optional[str] = None
    tags: List[str] = []
    # Extended SEO & Editorial Verification fields (all optional for backward compatibility)
    slug: Optional[str] = None
    language: str = "en"  # en | kn | hi
    translation_group: Optional[str] = None
    meta_title: Optional[str] = None
    meta_description: Optional[str] = None
    canonical_url: Optional[str] = None
    og_image_url: Optional[str] = None
    alt_text: Optional[str] = None
    crop_name: Optional[str] = None
    disease_name: Optional[str] = None
    symptoms: Optional[str] = None
    causes: Optional[str] = None
    preventive_info: Optional[str] = None
    expert_guidance: Optional[str] = None
    reference_urls: List[str] = []
    related_slugs: List[str] = []
    author_name: Optional[str] = None
    reviewer_name: Optional[str] = None
    review_status: str = "Draft"  # Draft | Agricultural verification | Editorial review | Approved | Published | Updated | Archived
    indexing_status: str = "noindex"  # index | noindex
    published_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoTicketMessage(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    sender_id: str
    sender_name: str
    sender_role: str
    message: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class MongoTicket(BaseModel):
    id: str = Field(default_factory=generate_uuid)
    user_id: str
    user_name: str
    subject: str
    description: str
    status: str = "OPEN" # OPEN, IN_PROGRESS, RESOLVED
    priority: str = "MEDIUM" # LOW, MEDIUM, HIGH, URGENT
    messages: List[MongoTicketMessage] = []
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    resolved_at: Optional[datetime] = None
