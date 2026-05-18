import ipaddress
import socket
from typing import Iterable, Optional
from urllib.parse import urlparse

from app.errors import InvalidDeployedUrlError

ALLOWED_SCHEMES = {"http", "https"}
BLOCKED_HOSTNAMES = {"localhost"}
METADATA_IPV4 = ipaddress.ip_address("169.254.169.254")
ZERO_IPV4 = ipaddress.ip_address("0.0.0.0")


def _reject(message: Optional[str] = None) -> None:
    raise InvalidDeployedUrlError(message)


def is_blocked_ip(addr: ipaddress._BaseAddress) -> bool:
    if addr == ZERO_IPV4 or addr == METADATA_IPV4:
        return True
    if addr.is_loopback or addr.is_private or addr.is_link_local:
        return True
    if addr.is_multicast or addr.is_reserved or addr.is_unspecified:
        return True
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        return is_blocked_ip(addr.ipv4_mapped)
    return False


def _check_resolved_ips(ips: Iterable[ipaddress._BaseAddress]) -> None:
    seen = False
    for addr in ips:
        seen = True
        if is_blocked_ip(addr):
            _reject()
    if not seen:
        _reject()


def resolve_host_ips(hostname: str, port: int) -> list[ipaddress._BaseAddress]:
    try:
        infos = socket.getaddrinfo(
            hostname,
            port,
            type=socket.SOCK_STREAM,
        )
    except socket.gaierror:
        _reject()

    ips: list[ipaddress._BaseAddress] = []
    for family, _, _, _, sockaddr in infos:
        if family == socket.AF_INET:
            ips.append(ipaddress.ip_address(sockaddr[0]))
        elif family == socket.AF_INET6:
            ips.append(ipaddress.ip_address(sockaddr[0]))
    return ips


def validate_deployed_url(url: str) -> None:
    value = (url or "").strip()
    if not value:
        _reject()

    parsed = urlparse(value)

    if parsed.scheme not in ALLOWED_SCHEMES:
        _reject()

    if parsed.username or parsed.password:
        _reject()

    hostname = parsed.hostname
    if not hostname:
        _reject()

    host = hostname.lower().rstrip(".")
    if host in BLOCKED_HOSTNAMES or host.endswith(".localhost"):
        _reject()

    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        _check_resolved_ips(resolve_host_ips(host, port))
    else:
        _check_resolved_ips([literal])
