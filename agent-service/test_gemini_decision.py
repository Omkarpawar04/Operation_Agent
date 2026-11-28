
from ai.decision_service import DecisionService

decision_service = DecisionService()

assessment = {
    "assessment_completed": True,
    "score": 5.5,
    "maximum_score": 10,
    "feedback": [
        "Needs improvement in fluency",
        "Low confidence while speaking",
        "Good understanding of basic concepts"
    ]
}

result = decision_service.analyze_assessment(
    task_type="check_communication_readiness",
    current_stage="communication",
    assessment_result=assessment
)

print("\nGEMINI REASONING RESULT:")
print(result)
