from enum import Enum


class StudentStage(str, Enum):
    LEARNING = "learning"
    COMMUNICATION = "communication"
    TECHNICAL_MOCKS = "technical_mocks"
    FINAL_MOCK = "final_mock"
    JOB_READY = "job_ready"
    PLACED = "placed"