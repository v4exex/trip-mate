from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DB_URL: str
    KAKAO_REST_KEY: str = ""  # 카카오 길찾기용 REST API 키. 비어 있으면 길찾기는 503
    ANTHROPIC_API_KEY: str = ""

    model_config = SettingsConfigDict(env_file=Path(__file__).parent / ".env")


settings = Settings()
