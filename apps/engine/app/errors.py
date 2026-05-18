from typing import Optional


class ShipcheckError(Exception):
    code: str = "internal_error"
    status_code: int = 500
    default_message: str = "An unexpected error occurred. Please try again later."

    def __init__(self, message: Optional[str] = None) -> None:
        self.public_message = message or self.default_message

    def to_detail(self) -> dict[str, str]:
        return {"code": self.code, "message": self.public_message}


class GitHubFetchError(ShipcheckError):
    code = "github_fetch_failed"
    status_code = 502
    default_message = "Could not fetch repository data from GitHub."


class GitHubRateLimitError(ShipcheckError):
    code = "github_rate_limited"
    status_code = 429
    default_message = "GitHub rate limit reached. Try again later."


class RepoNotFoundError(ShipcheckError):
    code = "repo_not_found"
    status_code = 404
    default_message = "Repository not found or not accessible."


class NoPriorityFilesError(ShipcheckError):
    code = "no_priority_files"
    status_code = 400
    default_message = "No scannable source files found in this repository."


class InvalidDeployedUrlError(ShipcheckError):
    code = "invalid_deployed_url"
    status_code = 400
    default_message = "Deployed URL is not allowed."


INVALID_REPO_URL_DETAIL: dict[str, str] = {
    "code": "invalid_repo_url",
    "message": "Could not parse GitHub repository URL.",
}
