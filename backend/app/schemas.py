from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserRegister(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    city: str = Field(default="Bengaluru", min_length=1, max_length=120)
    diet: Literal["veg", "nonveg", "jain", "eggetarian"] = "veg"
    allergens: list[str] = Field(default_factory=list)
    budget: float = Field(default=500, gt=0)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: EmailStr
    city: str
    diet: str
    allergens: list[str]
    budget: float


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
