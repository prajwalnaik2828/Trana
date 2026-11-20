"""Decision log service.
Owner: Person C (Command).

Re-exports decision_log processor.
"""

from app.insights.log import decision_log

__all__ = ["decision_log"]
