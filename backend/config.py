from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    KAKAO_REST_KEY: str = ""  # 카카오 길찾기용 REST API 키. 비어 있으면 길찾기는 503
    
    DB_URL: str
    ANTHROPIC_API_KEY: str = ""
    VOYAGE_API_KEY: str
    DATA_GO_KR_KEY: str = ""

    model_config = SettingsConfigDict(env_file=Path(__file__).parent / ".env")


settings = Settings()
