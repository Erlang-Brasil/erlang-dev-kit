import * as vscode from "vscode";

/**
 * Lists the app folders under `<folder>/apps`, the layout rebar3's "release" template creates
 * (confirmed by generating one and adding a second app: both land as siblings under `apps/`).
 * Returns `undefined` when there's no `apps/` directory at all (not an umbrella-shaped project).
 */
export async function listUmbrellaApps(folderUri: vscode.Uri): Promise<string[] | undefined> {
  const appsUri = vscode.Uri.joinPath(folderUri, "apps");
  let entries: [string, vscode.FileType][];
  try {
    entries = await vscode.workspace.fs.readDirectory(appsUri);
  } catch {
    return undefined;
  }
  const names = entries
    .filter(([, type]) => (type & vscode.FileType.Directory) !== 0)
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));
  return names.length > 0 ? names : undefined;
}
