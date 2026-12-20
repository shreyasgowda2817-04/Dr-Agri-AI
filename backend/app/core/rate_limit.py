from slowapi import Limiter
from slowapi.util import get_remote_address

# Shared rate limiter across FastAPI app and all route modules
limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])
