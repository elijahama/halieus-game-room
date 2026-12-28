import { copyFile, lstat, mkdir } from "node:fs/promises";

// The compiled handler resolves ../../../data relative to server/dist/server/src.
// server/data also contains private state. Never recurse through it.
const output = new URL("../server/dist/server/data/word-board/",import.meta.url);
await mkdir(output,{recursive:true});
for (const name of ["scowl-en-us.dic","SCOWL-COPYRIGHT.txt"]) {
  const source = new URL("../server/data/word-board/"+name,import.meta.url);
  if (!(await lstat(source)).isFile()) throw new Error("Expected a regular dictionary asset: "+name);
  await copyFile(source,new URL(name,output));
}
