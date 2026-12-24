from sqlalchemy import Column, Float, Integer, JSON, String

from app.database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password = Column(String(255), nullable=False)  # Stores a password hash, never plaintext.
    city = Column(String(120), nullable=False, default="Bengaluru")
    diet = Column(String(30), nullable=False, default="veg")
    allergens = Column(JSON, nullable=False, default=list)
    budget = Column(Float, nullable=False, default=500)
