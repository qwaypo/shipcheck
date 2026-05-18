import { NextResponse } from "next/server";
import { fetchFileContent, fetchRepoTree, parseRepoUrl } from "@/lib/github";
import { scanRepo } from "@/lib/scanner";

function shouldFetchFile(path: string) {
  return (
    path === "package.json" ||
    /^next\.config\.(js|ts|mjs)$/.test(path) ||
    path === ".env.example" ||
    path === ".env" ||
    /^middleware\.(ts|js)$/.test(path) ||
    path.startsWith("app/api/") ||
    path.startsWith("pages/api/") ||
    path.startsWith("server/") ||
    /(stripe|cors|webhook|auth|middleware)/i.test(path)
  );
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const repoUrl = body.repoUrl;

    if (!repoUrl || typeof repoUrl !== "string") {
      return NextResponse.json(
        { error: "Enter a public GitHub repo URL." },
        { status: 400 }
      );
    }

    const { owner, repo } = parseRepoUrl(repoUrl);
    const tree = await fetchRepoTree(owner, repo);

    const allPaths = tree
  .filter((item) => item.type === "blob")
  .map((item) => item.path)
  .filter(shouldFetchFile);

const priorityFiles = [
  "package.json",
  "next.config.js",
  "next.config.ts",
  "next.config.mjs",
  ".env.example",
  ".env",
  "middleware.ts",
  "middleware.js",
];

const candidateFiles = [
  ...priorityFiles.filter((path) => allPaths.includes(path)),
  ...allPaths.filter((path) => !priorityFiles.includes(path)),
].slice(0, 30);

    const files = [];

    for (const path of candidateFiles) {
      if (path === ".env") {
        files.push({
          path,
          content: "[Shipcheck detected a committed .env file but did not read its contents.]",
        });
        continue;
      }

      const content = await fetchFileContent(owner, repo, path);

      if (content) {
        files.push({ path, content });
      }
    }

    const result = scanRepo(files);

    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Shipcheck could not scan this repository.";

    return NextResponse.json({ error: message }, { status: 400 });
  }
}