export function projectInviteLink(projectsPath: string, code: string): string {
  const url = new URL(projectsPath, window.location.origin);
  url.hash = new URLSearchParams({ invite: code }).toString();
  return url.href;
}
