"""China Leapmotor cryptography, request signing, and GCJ-02/WGS-84 coordinate transforms.

Protocol and cryptographic algorithms adapted from MiRaToo/ha-leapmotor-cn (AGPL-3.0).
Uses `cryptography` (no pycryptodome dependency).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import math
import uuid
from typing import Any

from cryptography.hazmat.primitives import padding as _sym_pad
from cryptography.hazmat.primitives import serialization as _ser
from cryptography.hazmat.primitives.asymmetric import padding as _asym_pad
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

# Hardcoded RSA-1024 public key used by the China Leapmotor account service.
RSA_PUBLIC_KEY = (
    "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDHUIQKhkwNqJFTZPe98mC1lmpbY9r/+7PEWZg8ebqY"
    "XT3sumKRaQ0zcoTx42x0iybmCRXy4CcZrgGAbwKzwqwNw0rFquJ6c7mgQA6k3lZU3p96qBlzK7DSko"
    "FR6mO9pjcd2hlJ8wH+IwI5b8IWWZhwVN/4cM7npG0S0zeRn3soEwIDAQAB"
)

DEFAULT_OPERPWD_AES_KEY = "f1cf0c025baec0e2"
DEFAULT_OPERPWD_AES_IV = "6b6a1fe94e133fd7"

_A_GCJ = 6378245.0
_EE_GCJ = 0.00669342162296594323


def b64url_decode(text: str) -> bytes:
    """Decode base64url (with or without '=' padding)."""
    s = text.replace("-", "+").replace("_", "/")
    s += "=" * (-len(s) % 4)
    return base64.b64decode(s)


def derive_hkdf_key(car_token: str, sign_param: dict[str, Any]) -> str:
    """Derive the 32-byte signing key (hex) from the car JWT and signParam {r2, r3}."""
    parts = (car_token or "").split(".")
    if len(parts) != 3:
        raise ValueError("car_token must be a 3-part JWT")
    r2 = b64url_decode(sign_param["r2"])
    r3 = b64url_decode(sign_param["r3"])
    sig = b64url_decode(parts[2])
    n = min(len(r2), len(r3), len(sig))
    key = bytes(a ^ b ^ c for a, b, c in zip(r2[:n], r3[:n], sig[:n]))
    return key.hex()


def sort_and_concat(values: dict[str, Any]) -> str:
    """Sort dict by key lexicographically and concatenate stringified values."""
    return "".join(str(values[k]) for k in sorted(values))


def sign_sha256(values: dict[str, Any], *, upper: bool = True) -> str:
    digest = hashlib.sha256(sort_and_concat(values).encode("utf-8")).hexdigest()
    return digest.upper() if upper else digest


def sign_hmac_sha256(key: bytes, values: dict[str, Any], *, upper: bool = False) -> str:
    digest = hmac.new(key, sort_and_concat(values).encode("utf-8"), hashlib.sha256).hexdigest()
    return digest.upper() if upper else digest


def md5_mid16(text: str) -> str:
    """MD5 hex slice [8:24] used by China account refresh and legacy param signing."""
    return hashlib.md5(text.encode("utf-8")).hexdigest()[8:24]


def derive_operpwd_key_iv(token: str | None) -> tuple[str, str]:
    """Derive AES-128-CBC key and IV from a >=64-char token (or fallback constants)."""
    if not token or len(token) < 64:
        return DEFAULT_OPERPWD_AES_KEY, DEFAULT_OPERPWD_AES_IV
    return (
        hashlib.md5(token[:32].encode("utf-8")).hexdigest()[8:24],
        hashlib.md5(token[32:64].encode("utf-8")).hexdigest()[8:24],
    )


def encrypt_operate_pwd(pin: str, token: str | None = None) -> str:
    """Encrypt the 4- or 6-digit operate PIN with AES-128-CBC + PKCS7 + base64."""
    key, iv = derive_operpwd_key_iv(token)
    padder = _sym_pad.PKCS7(128).padder()
    padded = padder.update(pin.encode("utf-8")) + padder.finalize()
    encryptor = Cipher(algorithms.AES(key.encode("utf-8")), modes.CBC(iv.encode("utf-8"))).encryptor()
    return base64.b64encode(encryptor.update(padded) + encryptor.finalize()).decode("ascii")


def rsa_encrypt_b64url(text: str) -> str:
    """Encrypt parameter (phone number) using RSA-1024 PKCS#1 v1.5 → base64url (unpadded)."""
    pub = _ser.load_der_public_key(base64.b64decode(RSA_PUBLIC_KEY))
    ct = pub.encrypt(text.encode("utf-8"), _asym_pad.PKCS1v15())
    return base64.urlsafe_b64encode(ct).decode("ascii").rstrip("=")


def new_device_id() -> str:
    """Generate a 32-char lowercase hex device ID."""
    return uuid.uuid4().hex


def _out_of_china(lat: float, lon: float) -> bool:
    return not (73.66 < lon < 135.05 and 3.86 < lat < 53.55)


def _transform_lat(x: float, y: float) -> float:
    ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    ret += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(y * math.pi) + 40.0 * math.sin(y / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (160.0 * math.sin(y / 12.0 * math.pi) + 320.0 * math.sin(y * math.pi / 30.0)) * 2.0 / 3.0
    return ret


def _transform_lon(x: float, y: float) -> float:
    ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    ret += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(x * math.pi) + 40.0 * math.sin(x / 3.0 * math.pi)) * 2.0 / 3.0
    ret += (150.0 * math.sin(x / 12.0 * math.pi) + 300.0 * math.sin(x / 30.0 * math.pi)) * 2.0 / 3.0
    return ret


def _delta(lat: float, lon: float) -> tuple[float, float]:
    d_lat = _transform_lat(lon - 105.0, lat - 35.0)
    d_lon = _transform_lon(lon - 105.0, lat - 35.0)
    rad_lat = lat / 180.0 * math.pi
    magic = math.sin(rad_lat)
    magic = 1.0 - _EE_GCJ * magic * magic
    sqrt_magic = math.sqrt(magic)
    d_lat = (d_lat * 180.0) / ((_A_GCJ * (1.0 - _EE_GCJ)) / (magic * sqrt_magic) * math.pi)
    d_lon = (d_lon * 180.0) / (_A_GCJ / sqrt_magic * math.cos(rad_lat) * math.pi)
    return d_lat, d_lon


def wgs84_to_gcj02(lat: float, lon: float) -> tuple[float, float]:
    """Convert WGS-84 coordinates to GCJ-02 (for China maps / Amap / car nav)."""
    if _out_of_china(lat, lon):
        return lat, lon
    d_lat, d_lon = _delta(lat, lon)
    return lat + d_lat, lon + d_lon


def gcj02_to_wgs84(lat: float, lon: float) -> tuple[float, float]:
    """Convert GCJ-02 coordinates (from China vehicle telemetry) to WGS-84."""
    if _out_of_china(lat, lon):
        return lat, lon
    d_lat, d_lon = _delta(lat, lon)
    w_lat, w_lon = lat - d_lat, lon - d_lon
    d_lat2, d_lon2 = _delta(w_lat, w_lon)
    return lat - d_lat2, lon - d_lon2
