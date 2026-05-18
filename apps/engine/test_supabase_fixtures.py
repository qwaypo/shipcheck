import pytest

from conftest import load_local_fixture
from spike_scan import check_supabase_rls


def test_check_supabase_rls_policy_good_no_finding() -> None:
    assert check_supabase_rls(load_local_fixture("supabase-policy-good")) is None


def test_check_supabase_rls_weak_finding() -> None:
    finding = check_supabase_rls(load_local_fixture("supabase-weak"))

    assert finding is not None
    assert finding.check_id == "supabase_rls_policy_evidence_missing"
    assert finding.severity == "high"
    assert finding.confidence in {"low", "medium"}
