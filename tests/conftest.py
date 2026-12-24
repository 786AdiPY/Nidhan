import os
import tempfile

# API tests run against a throwaway data folder, never the developer's real .platform_data.
os.environ["NIRNAY_DATA_DIR"] = tempfile.mkdtemp(prefix="nirnay-tests-")
os.environ["NIRNAY_LLM_NO_RETRY"] = "1"
os.environ["NIRNAY_ALLOW_RULE_BASED"] = "1"  # tests run without a provider; real use never sets this
os.environ.setdefault("NIRNAY_SEED_DEMO", "1")  # the API tests use the built-in demo incidents
# Tests must never write to a real database. An empty value also stops the git-ignored .env from filling these in.
for _var in ("DATABASE_URL", "POSTGRES_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_KEY"):
    os.environ[_var] = ""

import pytest

from backend.orchestrator import llm_client


@pytest.fixture(autouse=True)
def _hermetic_llm(monkeypatch, tmp_path):
    """Tests never read the developer's saved .env or call a real provider."""
    monkeypatch.setattr(llm_client, "DOTENV_PATH", tmp_path / "no.env")
    for var in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "OPENAI_API_KEY", "NIRNAY_PROVIDER", "NIRNAY_MODEL"):
        monkeypatch.delenv(var, raising=False)
