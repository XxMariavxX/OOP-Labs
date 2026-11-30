function getProjectRoot(filePath) {
  if (!filePath) return "";
  const normalized = String(filePath).replace(/\\/g, "/").replace(/\/+$/, "");
  const slashIndex = normalized.lastIndexOf("/");
  return slashIndex === -1 ? "" : normalized.slice(0, slashIndex);
}

function getRootName(filePath) {
  const root = getProjectRoot(filePath);
  if (!root) return "";
  const parts = root.split("/").filter(Boolean);
  return parts.length > 0 ? parts[0] : root;
}

export class Manager {
  constructor(analysis, viewer) {
    this.analysis = analysis;
    this.viewer = viewer;

    this.folderInput = document.getElementById("folderInput");
    this.fileInput = document.getElementById("fileInput");
    this.status = document.getElementById("status");
    this.pickFileBtn = document.getElementById("pickFileBtn");

    this.initEv();
  }

  initEv() {
    this.initPicker();
    this.initFilePicker();

    if (this.folderInput) {
      this.folderInput.addEventListener("change", async (e) => {
        if (this.status) this.status.textContent = "Читання файлів...";
        if (this.viewer) this.viewer.reset();

        let files = [];
        const raw = e.target.files || [];
        for (let i = 0; i < raw.length; i++) {
          const f = raw[i];
          if (/\.(cpp|h|rc)$/i.test(f.name)) files.push(f);
        }

        const folderName =
          files.length > 0
            ? getRootName(files[0].webkitRelativePath || files[0].name) ||
              files[0].name
            : "";

        await this.processFiles(files, `Папка "${folderName}"`);
      });
    }

    if (this.fileInput) {
      this.fileInput.addEventListener("change", async (e) => {
        if (this.status) this.status.textContent = "Читання файлів...";
        if (this.viewer) this.viewer.reset();

        const raw = e.target.files || [];
        const files = [];
        for (let i = 0; i < raw.length; i++) {
          const f = raw[i];
          if (/\.(cpp|h|hpp|cc|cxx|rc)$/i.test(f.name)) files.push(f);
        }

        if (files.length === 0) {
          if (this.status) this.status.textContent = "Не обрано жодного C++ файлу";
          return;
        }

        const mainId = files[0].name;
        const rootName = getRootName(
          files[0].webkitRelativePath || files[0].name
        );
        const label =
          rootName && rootName !== mainId
            ? `Файл "${mainId}" (папка "${rootName}")`
            : `Файл "${mainId}"`;
        await this.processFiles(files, label, mainId);
      });
    }
  }

  initPicker() {
    const pickBtn = document.getElementById("pickBtn");
    if (!pickBtn) return;

    pickBtn.addEventListener("click", async () => {
      if (!window.showDirectoryPicker) {
        this.folderInput.click();
        return;
      }

      let dirHandle;
      try {
        dirHandle = await window.showDirectoryPicker();
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (this.status) this.status.textContent = `Помилка вибору папки: ${err && err.message ? err.message : err}`;
        console.error(err);
        return;
      }

      if (this.status) this.status.textContent = "Читання файлів...";
      if (this.viewer) this.viewer.reset();
      this.scanned = 0;
      const files = [];
      try {
        await new Promise((resolve) => setTimeout(resolve, 0));
        await this.collectHandle(dirHandle, files);
      } catch (err) {
        if (this.status) this.status.textContent = `Помилка: ${err && err.message ? err.message : err}`;
        return;
      }

      if (files.length === 0) {
        if (this.status) this.status.textContent = `У папці "${dirHandle.name}" немає .cpp/.h/.rc файлів`;
        return;
      }

      await this.processFiles(files, `Папка "${dirHandle.name}"`);
    });
  }

  initFilePicker() {
    if (!this.pickFileBtn) return;

    this.pickFileBtn.addEventListener("click", async () => {
      if (window.showOpenFilePicker) {
        let handles;
        try {
          handles = await window.showOpenFilePicker({
            multiple: true,
            types: [
              {
                description: "C++ files",
                accept: {
                  "text/plain": [".cpp", ".h", ".hpp", ".cc", ".cxx", ".rc"],
                },
              },
            ],
          });
        } catch (err) {
          if (err && err.name === "AbortError") return;
          if (this.status) this.status.textContent = `Помилка вибору файлу: ${err && err.message ? err.message : err}`;
          console.error(err);
          return;
        }

        const files = [];
        try {
          for (const handle of handles) {
            const file = await handle.getFile();
            if (/\.(cpp|h|hpp|cc|cxx|rc)$/i.test(file.name)) files.push(file);
          }
        } catch (err) {
          if (this.status) this.status.textContent = `Помилка: ${err && err.message ? err.message : err}`;
          console.error(err);
          return;
        }

        if (files.length === 0) {
          if (this.status) this.status.textContent = "Не обрано жодного C++ файлу";
          return;
        }

        const mainId = files[0].name;
        let dirHandle = null;

        if (window.showDirectoryPicker) {
          try {
            dirHandle = await window.showDirectoryPicker();
          } catch (err) {
            if (
              err &&
              (err.name === "AbortError" || err.name === "SecurityError")
            ) {
              dirHandle = null;
            } else {
              if (this.status) this.status.textContent = `Помилка вибору папки: ${err && err.message ? err.message : err}`;
              console.error(err);
              return;
            }
          }
        }

        if (dirHandle) {
          if (this.status) this.status.textContent = "Читання файлів...";
          if (this.viewer) this.viewer.reset();
          this.scanned = 0;
          const scanned = [];
          try {
            await this.collectHandle(dirHandle, scanned);
          } catch (err) {
            if (this.status) this.status.textContent = `Помилка: ${err && err.message ? err.message : err}`;
            console.error(err);
            return;
          }

          if (scanned.length > 0) {
            await this.processFiles(
              scanned,
              `Файл "${mainId}" (папка "${dirHandle.name}")`,
              mainId
            );
            return;
          }
        }

        await this.processFiles(files, `Файл "${mainId}"`, mainId);
        return;
      }

      if (this.fileInput) this.fileInput.click();
    });
  }

  async collectHandle(dirHandle, files) {
    for await (const handle of dirHandle.values()) {
      if (++this.scanned % 500 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
      if (handle.kind === "directory") {
        await this.collectHandle(handle, files);
      } else if (/\.(cpp|h|rc)$/i.test(handle.name)) {
        try {
          files.push(await handle.getFile());
        } catch (err) {
          console.warn(err);
        }
      }
    }
  }

  async processFiles(files, statusLabel = "", mainFileId = null) {
    if (this.viewer) this.viewer.reset();
    try {
      const cppFiles = (files || []).filter(
        (f) =>
          f.name.endsWith(".cpp") ||
          f.name.endsWith(".h") ||
          f.name.endsWith(".rc")
      );

      if (cppFiles.length === 0) {
        throw new Error("Папка порожня або не містить C++ файлів (.cpp, .h, .rc).");
      }

      if (this.status) this.status.textContent = `Обробка... (знайдено файлів: ${files.length})`;

      await this.analysis.finder(files, (msg) => {
        if (this.status) this.status.textContent = msg;
      });

      const resolvedMain =
        mainFileId && this.analysis.fileNodes.some((n) => n.id === mainFileId)
          ? mainFileId
          : null;

      if (this.status) {
        const label = statusLabel || "Проєкт";
        this.status.textContent = `${label}:   C++ файлів ${this.analysis.cppFilesCount}`;
      }

      if (this.viewer) {
        this.viewer.setMainFile(resolvedMain);
        this.viewer.render(this.analysis.fileNodes);
      }
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (this.status) {
        this.status.textContent = `Помилка: ${message}`;
      }
      if (this.viewer) this.viewer.reset();
      console.error("processFiles error:", err);
    }
  }
}