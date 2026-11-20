"""Hardened confidence band boundary tests.
Owner: Person A.
"""

import pytest
from app import settings
from app.trust.confidence import band_for


def test_band_boundaries_confirmed():
    """Confidence >= BAND_CONFIRMED_MIN is confirmed."""
    assert band_for(settings.BAND_CONFIRMED_MIN) == "confirmed"
    assert band_for(settings.BAND_CONFIRMED_MIN + 0.001) == "confirmed"
    assert band_for(1.0) == "confirmed"


def test_band_boundaries_unconfirmed():
    """BAND_UNCONFIRMED_MIN <= confidence < BAND_CONFIRMED_MIN is unconfirmed."""
    assert band_for(settings.BAND_CONFIRMED_MIN - 0.0001) == "unconfirmed"
    assert band_for(0.55) == "unconfirmed"
    assert band_for(settings.BAND_UNCONFIRMED_MIN) == "unconfirmed"
    assert band_for(settings.BAND_UNCONFIRMED_MIN + 0.0001) == "unconfirmed"


def test_band_boundaries_uncertain():
    """Confidence < BAND_UNCONFIRMED_MIN is uncertain."""
    assert band_for(settings.BAND_UNCONFIRMED_MIN - 0.0001) == "uncertain"
    assert band_for(0.20) == "uncertain"
    assert band_for(0.0) == "uncertain"
    assert band_for(-0.1) == "uncertain"
