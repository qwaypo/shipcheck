function jsonResponse(body: unknown, status: number) {
  return Response.json(body, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function publicBackendError(body: unknown) {
  if (!isRecord(body) || !isRecord(body.detail)) {
    return { detail: { code: "backend_error", message: "Scan failed." } };
  }

  const { code, message } = body.detail;
  if (typeof code !== "string" || typeof message !== "string") {
    return { detail: { code: "backend_error", message: "Scan failed." } };
  }

  return { detail: { code, message } };
}

export async function POST(request: Request) {
  const engineUrl = process.env.SHIPCHECK_ENGINE_URL;
  if (!engineUrl) {
    return jsonResponse(
      {
        detail: {
          code: "engine_url_missing",
          message: "Shipcheck engine URL is not configured.",
        },
      },
      500,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { detail: { code: "invalid_json", message: "Request body must be JSON." } },
      400,
    );
  }

  if (!isRecord(body) || typeof body.repo_url !== "string") {
    return jsonResponse(
      {
        detail: {
          code: "repo_url_required",
          message: "repo_url is required.",
        },
      },
      400,
    );
  }

  if (
    body.deployed_url !== undefined &&
    body.deployed_url !== null &&
    typeof body.deployed_url !== "string"
  ) {
    return jsonResponse(
      {
        detail: {
          code: "invalid_deployed_url",
          message: "deployed_url must be a string or null.",
        },
      },
      400,
    );
  }

  const deployedUrl =
    typeof body.deployed_url === "string" && body.deployed_url.trim()
      ? body.deployed_url
      : null;

  let response: Response;
  try {
    response = await fetch(`${engineUrl.replace(/\/$/, "")}/scan`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        repo_url: body.repo_url,
        deployed_url: deployedUrl,
      }),
    });
  } catch {
    return jsonResponse(
      {
        detail: {
          code: "backend_unreachable",
          message: "Shipcheck engine could not be reached.",
        },
      },
      502,
    );
  }

  const responseBody: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    return jsonResponse(publicBackendError(responseBody), response.status);
  }

  return jsonResponse(responseBody, response.status);
}
