const GITHUB_API = "https://api.github.com";

function getHeaders() {
  if (!process.env.GITHUB_TOKEN) {
    throw new Error("GITHUB_TOKEN is not set");
  }

  return {
    Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export function parseRepoUrl(url: string) {
  const match = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)\/?$/);

  if (!match) {
    throw new Error(
      "Enter a valid GitHub repo URL like https://github.com/owner/repo"
    );
  }

  return {
    owner: match[1],
    repo: match[2].replace(/\.git$/, ""),
  };
}

export async function fetchRepoTree(owner: string, repo: string) {
  const repoRes = await fetch(`${GITHUB_API}/repos/${owner}/${repo}`, {
    headers: getHeaders(),
  });

  if (!repoRes.ok) {
    throw new Error(
      "Shipcheck could not fetch that repository. Make sure it is public."
    );
  }

  const repoData = await repoRes.json();
  const branch = repoData.default_branch;

  const treeRes = await fetch(
    `${GITHUB_API}/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`,
    { headers: getHeaders() }
  );

  if (!treeRes.ok) {
    throw new Error("Shipcheck could not fetch the repository file tree.");
  }

  const treeData = await treeRes.json();

  return treeData.tree as Array<{
    path: string;
    type: "blob" | "tree";
    url: string;
  }>;
}

export async function fetchFileContent(
  owner: string,
  repo: string,
  path: string
) {
  const encodedPath = path
    .split("/")
    .map(encodeURIComponent)
    .join("/");

  const res = await fetch(
    `${GITHUB_API}/repos/${owner}/${repo}/contents/${encodedPath}`,
    { headers: getHeaders() }
  );

  if (!res.ok) {
    return null;
  }

  const data = await res.json();

  if (!data.content || data.encoding !== "base64") {
    return null;
  }

  return Buffer.from(data.content, "base64").toString("utf-8");
}