from typing import Optional
from urllib.parse import urlparse

from spike_scan import Finding


def check_deployed_https(deployed_url: str) -> Optional[Finding]:
    value = deployed_url.strip()
    if urlparse(value).scheme != "http":
        return None

    return Finding(
        check_id="deployed_url_not_https",
        title="Deployed URL is not using HTTPS",
        severity="high",
        confidence="high",
        evidence=[f"deployed URL — submitted value: {value}"],
        risk_summary=(
            "Shipcheck received a deployed URL that does not use HTTPS. Production apps "
            "should serve traffic over HTTPS before users, payments, or client data are involved."
        ),
        fix_prompt=(
            "# @cursor:fix\n"
            "Enable HTTPS for the deployed app at your hosting provider. Configure automatic "
            "HTTP to HTTPS redirects so all production traffic uses TLS."
        ),
        debug={"deployed_url_scheme": "http"},
    )
