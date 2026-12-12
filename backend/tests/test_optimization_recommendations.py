from app.api.jobs import _recommendations
from app.schemas.resume import Bullet, ExperienceItem, ResumeData


def test_recommendations_point_only_to_existing_matched_evidence() -> None:
    experience = ExperienceItem(
        id="experience-1",
        bullets=[Bullet(id="bullet-1", text="Built Python data pipelines for production.")],
    )
    data = ResumeData(experience=[experience], summary="Experienced engineer.")

    recommendations = _recommendations(data, ["Python", "Kubernetes"])

    assert len(recommendations) == 1
    assert recommendations[0].requirement == "Python"
    assert recommendations[0].evidence == experience.bullets[0].text
    assert recommendations[0].section == "experience"
    assert recommendations[0].entry_id == "experience-1"
    assert recommendations[0].item_id == "bullet-1"


def test_recommendation_ids_are_stable_for_same_target_and_requirement() -> None:
    data = ResumeData(summary="Python engineer.")
    first = _recommendations(data, ["Python"])
    second = _recommendations(data, ["Python"])
    assert first[0].id == second[0].id
