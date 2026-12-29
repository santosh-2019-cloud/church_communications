import { sheets } from "googleapis/build/src/apis/sheets/index";
import { GoogleAuth } from "google-auth-library";
import { stringify } from "csv-stringify/sync";

export async function readDirectorySheet(): Promise<string> {
  if (!process.env.GOOGLE_SHEET_ID)
    throw new Error("Google Sheet not configured");
  const auth = new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
  const client = sheets({ version: "v4", auth });
  const response = await client.spreadsheets.values.get(
    {
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: process.env.GOOGLE_SHEET_RANGE || "Members!A1:Z1001",
      valueRenderOption: "FORMATTED_VALUE",
    },
    { timeout: 15000 },
  );
  const rows = response.data.values ?? [];
  const header = rows[0];
  if (!header?.length) throw new Error("Configured Google Sheet is empty");
  return stringify(
    rows.map((row) => header.map((_value, index) => String(row[index] ?? ""))),
  );
}
