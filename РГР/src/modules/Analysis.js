const CPP_NAME = /\.(cpp|h|rc)$/i;
const DIRECTIVE_RE = /^[ \t]*#[ \t]*include[ \t]*(["<][^">\r\n]+[">])/gm;
const MAIN_RE = /\b(?:int|INT|Int|void|VOID)\s+(?:(?:WINAPI|APIENTRY|CALLBACK|__stdcall|__cdecl)\s+)*(?:main|wmain|_tmain|WinMain|wWinMain|_tWinMain)\s*\(/;
const BATCH_SIZE = 50;

const WINAPI_HEADERS = new Set(
  `windows.h windowsx.h commctrl.h commdlg.h shellapi.h shlobj.h shlwapi.h sdkddkver.h
   tchar.h objidl.h gdiplus.h mmsystem.h winuser.h windef.h richedit.h uxtheme.h dwmapi.h
   winsock2.h ws2tcpip.h d2d1.h dwrite.h wincodec.h psapi.h`.split(/\s+/)
);

const STD_HEADERS = new Set(
  `algorithm any array atomic barrier bit bitset cassert cctype cerrno cfenv cfloat charconv
   chrono cinttypes ciso646 climits clocale cmath codecvt compare complex concepts
   condition_variable coroutine cstdalign cstdarg cstdbool cstddef cstdint cstdio cstdlib
   cstring ctime cuchar cwchar cwctype deque exception execution expected filesystem format
   forward_list fstream functional future initializer_list iomanip ios iosfwd iostream istream
   iterator latch limits list locale map memory memory_resource mutex new numbers numeric
   optional ostream print queue random ranges ratio regex scoped_allocator semaphore set
   shared_mutex source_location span sstream stack stdexcept stop_token streambuf string
   string_view syncstream system_error thread tuple type_traits typeindex typeinfo
   unordered_map unordered_set utility valarray variant vector version csetjmp csignal
   assert.h complex.h ctype.h errno.h fenv.h float.h inttypes.h iso646.h limits.h locale.h
   math.h setjmp.h signal.h stdalign.h stdarg.h stdatomic.h stdbool.h stddef.h stdint.h
   stdio.h stdlib.h stdnoreturn.h string.h tgmath.h threads.h time.h uchar.h wchar.h wctype.h`
    .split(/\s+/)
);

const LIBRARY_SPECS = {
  winapi: { id: "lib:winapi", name: "Бібліотеки Windows API" },
  std: { id: "lib:std", name: "Стандартні бібліотеки C, C++" },
  other: { id: "lib:other", name: "Інші бібліотеки" },
};

export class Analysis {
  constructor() {
  }

  getNormalizedPath(file) {
    let rawPath = file._relativePath || file.webkitRelativePath || file.name;
    rawPath = rawPath.replace(/\\/g, "/");
    const parts = rawPath.split("/");
    return parts.length > 1 ? parts.slice(1).join("/") : rawPath;
  }

  normalizeKey(path) {
    const stack = [];
    for (const part of path.replace(/\\/g, "/").split("/")) {
      if (part === "" || part === ".") continue;
      if (part === "..") stack.pop();
      else stack.push(part);
    }
    return stack.join("/").toLowerCase();
  }

  stripComments(text) {
    const out = [];
    let quote = null;
    let inLine = false;
    let inBlock = false;

    for (let i = 0; i < text.length; i += 1) {
      const c = text[i];
      const next = text[i + 1];

      if (inLine) {
        if (c === "\n") {
          inLine = false;
          out.push(c);
        } else {
          out.push(" ");
        }
        continue;
      }

      if (inBlock) {
        if (c === "*" && next === "/") {
          inBlock = false;
          out.push("  ");
          i += 1;
        } else {
          out.push(c === "\n" ? "\n" : " ");
        }
        continue;
      }

      if (quote) {
        out.push(c);
        if (c === "\\" && i + 1 < text.length) {
          out.push(next);
          i += 1;
        } else if (c === quote || c === "\n") {
          quote = null;
        }
        continue;
      }

      if (c === "/" && next === "/") {
        inLine = true;
        out.push("  ");
        i += 1;
      } else if (c === "/" && next === "*") {
        inBlock = true;
        out.push("  ");
        i += 1;
      } else {
        if (c === '"' || c === "'") quote = c;
        out.push(c);
      }
    }

    return out.join("");
  }

  parseDirectives(text) {
    return [...text.matchAll(DIRECTIVE_RE)].map((match) => {
      const token = match[1];
      return {
        token,
        inner: token.slice(1, -1).replace(/\\/g, "/").trim(),
        angle: token.startsWith("<"),
        line: `#include ${token}`,
      };
    });
  }

  async readRecord(file, skipped) {
    let text;
    try {
      text = await file.text();
    } catch (err) {
      console.warn("Не вдалося прочитати файл:", file.name, err);
      skipped.push(file.name);
      return null;
    }

    const path = this.getNormalizedPath(file);
    const slash = path.lastIndexOf("/");
    const name = file.name;
    const dot = name.lastIndexOf(".");
    const ext = name.slice(dot + 1).toLowerCase();
    const stripped = this.stripComments(text);

    return {
      name,
      path,
      key: this.normalizeKey(path),
      dir: slash >= 0 ? path.slice(0, slash) : "",
      base: name.slice(0, dot),
      ext,
      directives: this.parseDirectives(stripped),
      hasMain: ext === "cpp" && MAIN_RE.test(stripped),
    };
  }

  async readRecords(files, onProgress, skipped) {
    const records = [];
    const total = files.length;

    for (let i = 0; i < total; i += BATCH_SIZE) {
      for (const file of files.slice(i, i + BATCH_SIZE)) {
        const record = await this.readRecord(file, skipped);
        if (record) records.push(record);
      }
      if (onProgress) onProgress(`Читання файлів: ${Math.min(i + BATCH_SIZE, total)}/${total}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return records;
  }

  groupRecords(records) {
    const groups = [];
    const byKey = new Map();

    for (const record of records) {
      if (record.ext === "rc") {
        groups.push({ id: `rc:${record.key}`, records: [record] });
        continue;
      }
      const groupKey = `${record.dir.toLowerCase()}/${record.base.toLowerCase()}`;
      if (!byKey.has(groupKey)) {
        const group = { id: `mod:${groupKey}`, records: [] };
        byKey.set(groupKey, group);
        groups.push(group);
      }
      byKey.get(groupKey).records.push(record);
    }

    return groups;
  }

  createModuleNode(group) {
    const first = group.records[0];
    if (first.ext === "rc") {
      return {
        id: group.id,
        kind: "rc",
        name: first.name,
        parts: [{ label: "rc", lines: first.directives.map((d) => d.line) }],
        includes: [],
        level: 0,
        isMain: false,
      };
    }

    const headers = group.records.filter((r) => r.ext === "h");
    const sources = group.records.filter((r) => r.ext === "cpp");
    const parts = [];
    if (headers.length > 0) {
      parts.push({ label: "h", lines: headers.flatMap((r) => r.directives.map((d) => d.line)) });
    }
    if (sources.length > 0) {
      parts.push({ label: "cpp", lines: sources.flatMap((r) => r.directives.map((d) => d.line)) });
    }

    const name = sources.length > 0
      ? `${sources[0].name}${headers.length > 0 ? ", h" : ""}`
      : headers[0].name;

    return {
      id: group.id,
      kind: "module",
      name,
      parts,
      includes: [],
      level: 0,
      isMain: false,
    };
  }

  buildIndex(records) {
    const byKey = new Map();
    const byName = new Map();
    for (const record of records) {
      byKey.set(record.key, record);
      const lower = record.name.toLowerCase();
      if (!byName.has(lower)) byName.set(lower, []);
      byName.get(lower).push(record);
    }
    return { records, byKey, byName };
  }

  findBySuffix(key, index) {
    const candidates = index.byName.get(key.split("/").pop()) || [];
    const hits = candidates.filter((r) => r.key === key || r.key.endsWith(`/${key}`));
    return hits.length === 1 ? hits[0] : null;
  }

  findByName(key, index) {
    const base = key.split("/").pop();
    const list = index.byName.get(base);
    return list && list.length === 1 ? list[0] : null;
  }

  findProjectRecord(record, inner, index) {
    const relative = this.normalizeKey(record.dir ? `${record.dir}/${inner}` : inner);
    const fromRoot = this.normalizeKey(inner);
    return (
      index.byKey.get(relative) ||
      index.byKey.get(fromRoot) ||
      this.findBySuffix(fromRoot, index) ||
      this.findByName(fromRoot, index)
    );
  }

  libraryNode(nodes, spec, header) {
    if (!nodes.has(spec.id)) {
      nodes.set(spec.id, {
        id: spec.id,
        kind: "library",
        name: spec.name,
        parts: [],
        headers: [],
        includes: [],
        level: 0,
        isMain: false,
      });
    }
    const node = nodes.get(spec.id);
    if (!node.headers.some((h) => h.toLowerCase() === header.toLowerCase())) {
      node.headers.push(header);
    }
    return spec.id;
  }

  externalNodeId(directive, nodes) {
    const base = directive.inner.split("/").pop();
    const lower = base.toLowerCase();
    if (WINAPI_HEADERS.has(lower)) return this.libraryNode(nodes, LIBRARY_SPECS.winapi, directive.inner);
    if (STD_HEADERS.has(lower)) return this.libraryNode(nodes, LIBRARY_SPECS.std, directive.inner);
    if (directive.angle) return this.libraryNode(nodes, LIBRARY_SPECS.other, directive.inner);

    const id = `ext:${directive.inner.toLowerCase()}`;
    if (!nodes.has(id)) {
      nodes.set(id, {
        id,
        kind: "external",
        name: base,
        parts: [],
        headers: [],
        includes: [],
        level: 0,
        isMain: false,
      });
    }
    return id;
  }

  resolveTarget(record, directive, context) {
    const found = this.findProjectRecord(record, directive.inner, context.index);
    if (found) return context.recordGroup.get(found).id;
    return this.externalNodeId(directive, context.nodes);
  }

  resolveGroupIncludes(group, context) {
    const includes = new Set();
    for (const record of group.records) {
      for (const directive of record.directives) {
        const targetId = this.resolveTarget(record, directive, context);
        if (targetId !== group.id) includes.add(targetId);
      }
    }
    return [...includes];
  }

  calculateLevels(nodes, ignoredId) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const memo = new Map();
    const visiting = new Set();

    const levelOf = (id) => {
      if (memo.has(id)) return memo.get(id);
      if (visiting.has(id)) return -1;

      const node = byId.get(id);
      visiting.add(id);
      let maxLevel = -1;
      for (const incId of node.includes) {
        if (incId === ignoredId || !byId.has(incId)) continue;
        maxLevel = Math.max(maxLevel, levelOf(incId));
      }
      visiting.delete(id);

      const level = maxLevel + 1;
      memo.set(id, level);
      return level;
    };

    for (const node of nodes) {
      node.level = levelOf(node.id);
    }

    return nodes;
  }

  pickMainNode(groups, records, recordGroup, mainFileId, nodes) {
    if (mainFileId) {
      const key = this.normalizeKey(mainFileId);
      const record = records.find((r) => r.path === mainFileId || r.key === key);
      if (record) return recordGroup.get(record).node;
    }

    const candidates = groups
      .filter((group) => group.records.some((r) => r.hasMain))
      .map((group) => group.node);
    if (candidates.length === 0) return null;

    this.calculateLevels(nodes, null);
    return candidates.reduce((best, node) => (node.level > best.level ? node : best));
  }

  applyMain(mainNode, nodes) {
    this.calculateLevels(nodes, mainNode ? mainNode.id : null);
    if (!mainNode) return;

    const others = nodes.filter((n) => n !== mainNode);
    mainNode.level = others.length > 0 ? Math.max(...others.map((n) => n.level)) + 1 : 0;
    mainNode.isMain = true;
  }

  async finder(files, onProgress, mainFileId = null) {
    if (!files) throw new Error("Список файлів порожній.");

    const cppFiles = Array.from(files).filter((f) => CPP_NAME.test(f.name));

    if (cppFiles.length === 0) {
      throw new Error("Не знайдено C++ файлів (.cpp, .h, .rc).");
    }

    const skipped = [];
    const records = await this.readRecords(cppFiles, onProgress, skipped);
    const groups = this.groupRecords(records);
    const nodes = new Map();
    const recordGroup = new Map();
    for (const group of groups) {
      group.node = this.createModuleNode(group);
      nodes.set(group.id, group.node);
      for (const record of group.records) recordGroup.set(record, group);
    }

    const context = { index: this.buildIndex(records), recordGroup, nodes };
    for (const group of groups) {
      group.node.includes = this.resolveGroupIncludes(group, context);
    }

    const all = [...nodes.values()];
    const mainNode = this.pickMainNode(groups, records, recordGroup, mainFileId, all);
    this.applyMain(mainNode, all);

    return {
      fileNodes: all,
      cppFilesCount: cppFiles.length,
      modulesCount: all.filter((n) => n.kind === "module" || n.kind === "rc").length,
      skipped,
      mainNodeId: mainNode ? mainNode.id : null,
    };
  }
}