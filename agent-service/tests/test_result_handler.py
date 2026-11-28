from agent.result_handler import TaskOutcome, classify_task_result


def test_waiting_for_batch_is_waiting():
    result = {
        "status": "waiting_for_batch",
        "success": False,
        "task_type": "check_learning_progress",
        "student_id": "student-123",
    }

    outcome = classify_task_result(result)

    assert outcome == TaskOutcome.WAITING