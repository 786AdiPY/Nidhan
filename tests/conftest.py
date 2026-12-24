import pytest

from backend.orchestrator import llm_client


@pytest.fixture(autouse=True)
def _hermetic_llm(monkeypatch, tmp_path):
    """Tests never read the developer's saved .env or call a real provider."""
    monkeypatch.setattr(llm_client, "DOTENV_PATH", tmp_path / "no.env")
    for var in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "NIRNAY_PROVIDER", "NIRNAY_MODEL"):
        monkeypatch.delenv(var, raising=False)
