// Import before the game modules. Persistence and session archives resolve
// their paths at module initialisation, even for simulated socket handlers.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "hgr-disposable-game-"));
process.env.HALIEUS_DATA_DIR = root;
process.env.HALIEUS_ACCOUNT_DATA_DIR = join(root, "accounts");
process.env.MEGA_MONOPOLY_DATA_DIR = join(root, "mega-board");
process.env.ROOM_SAVE_PATH = join(root, "mega-board", "rooms.json");

// The archive queue may still be draining at the final assertion. Only
// remove this test's directory after the event loop has completed its writes.
process.once("exit", () => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
