import pytest

from conftest import load_local_fixture
from spike_scan import check_stripe


@pytest.mark.parametrize(
    "fixture_name",
    ["stripe-webhook-good", "stripe-import-only"],
)
def test_check_stripe_no_finding(fixture_name: str) -> None:
    assert check_stripe(load_local_fixture(fixture_name)) is None


def test_check_stripe_webhook_bad_finding() -> None:
    finding = check_stripe(load_local_fixture("stripe-webhook-bad"))

    assert finding is not None
    assert finding.check_id == "stripe_webhook_signature_missing"
    assert finding.severity == "critical"
