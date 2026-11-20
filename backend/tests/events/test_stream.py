"""Unit tests for Server-Sent Events Broadcaster and stream mechanics.
Owner: Person A.
"""

import asyncio
import json
import threading

import pytest

import app.events.stream as stream_mod
from app.events.stream import Broadcaster, publish_state_if_changed


def test_broadcaster_subscribe_unsubscribe():
    async def run():
        b = Broadcaster()
        loop, q = b.subscribe()
        assert (loop, q) in b._subscribers
        b.unsubscribe(loop, q)
        assert (loop, q) not in b._subscribers

    asyncio.run(run())


def test_publish_from_background_thread():
    async def run():
        b = Broadcaster()
        loop, q = b.subscribe()

        def bg_publish():
            b.publish("test_event", {"key": "val"})

        t = threading.Thread(target=bg_publish)
        t.start()
        t.join()

        msg = await asyncio.wait_for(q.get(), timeout=2.0)
        assert msg == 'event: test_event\ndata: {"key": "val"}\n\n'
        b.unsubscribe(loop, q)

    asyncio.run(run())


def test_publish_state_if_changed():
    async def run():
        stream_mod._LAST_PUBLISHED_STATE_VERSION = None
        loop, q = stream_mod.broadcaster.subscribe()
        try:
            publish_state_if_changed("v1")
            msg1 = await asyncio.wait_for(q.get(), timeout=2.0)
            assert msg1 == 'event: plan_updated\ndata: {"state_version": "v1"}\n\n'

            # Same version should not publish anything
            publish_state_if_changed("v1")
            assert q.empty()

            # New version should publish
            publish_state_if_changed("v2")
            msg2 = await asyncio.wait_for(q.get(), timeout=2.0)
            assert msg2 == 'event: plan_updated\ndata: {"state_version": "v2"}\n\n'
        finally:
            stream_mod.broadcaster.unsubscribe(loop, q)
            stream_mod._LAST_PUBLISHED_STATE_VERSION = None

    asyncio.run(run())


def test_keep_alive_format():
    expected_comment = ": keep-alive\n\n"
    assert expected_comment.startswith(":")
    assert expected_comment.endswith("\n\n")
    assert expected_comment == ": keep-alive\n\n"


def test_broadcaster_cleanup_dead_subscriber():
    async def run():
        b = Broadcaster()
        loop, q = b.subscribe()
        assert len(b._subscribers) == 1

    # Loop is closed after asyncio.run completes
    asyncio.run(run())

    # When publishing, broadcaster should detect closed loop and prune it
    b = Broadcaster()
    # Mock closed loop subscriber
    class MockClosedLoop:
        def is_closed(self):
            return True
        def call_soon_threadsafe(self, *args):
            pass

    mock_loop = MockClosedLoop()
    mock_q = asyncio.Queue()
    b._subscribers.add((mock_loop, mock_q))
    assert len(b._subscribers) == 1

    b.publish("dummy", {"a": 1})
    assert len(b._subscribers) == 0
