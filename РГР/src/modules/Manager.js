const CPP_NAME = /\.(cpp|h|hpp|cc|cxx|rc)$/i;

export class Manager {
  constructor(analysis, viewer) {
    this.analysis = analysis;
    this.viewer = viewer;

    this.folderInput = document.getElementById("folderInput");
    this.fileInput = document.getElementById("fileInput");
    this.status = document.getElementById("status");
    this.pickBtn = document.getElementById("pickBtn");
    this.pickFileBtn = document.getElementById("pickFileBtn");

    this.projectFiles = [];
    this.projectLabel = "";

    this.initEv();
  }

  getFileId(file) {
    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, "/");
    const parts = rel.split("/");
    return parts.length > 1 ? parts.slice(1).join("/") : parts[0];
  }

  initEv() {
    if (this.pickBtn && this.folderInput) {
      this.pickBtn.addEventListener("click", () => this.folderInput.click());
    }

    if (this.folderInput) {
      this.folderInput.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || []).filter((f) => CPP_NAME.test(f.name));
        const root = files.length > 0 && files[0].webkitRelativePath
          ? files[0].webkitRelativePath.split("/")[0]
          : "";
        await this.loadProject(files, root ? `Папка "${root}"` : "Файли");
        e.target.value = "";
      });
    }

    if (this.pickFileBtn) {
      this.pickFileBtn.addEventListener("click", () => {
        if (this.fileInput) this.fileInput.click();
      });
    }

    if (this.fileInput) {
      this.fileInput.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || []).filter((f) => CPP_NAME.test(f.name));
        await this.openFiles(files);
        e.target.value = "";
      });
    }
  }

  async loadProject(files, label, mainFileId = null) {
    if (this.status) this.status.textContent = "Читання файлів...";
    if (this.viewer) this.viewer.reset();

    if (files.length === 0) {
      this.projectFiles = [];
      if (this.status) this.status.textContent = "Не обрано жодного C++ файлу";
      return;
    }

    this.projectFiles = files;
    this.projectLabel = label;

    const folderMatch = label.match(/^Папка "([^"]+)"/);
    this.folderName = folderMatch ? folderMatch[1] : null;
    this.mainFileName = mainFileId;

    await this.processFiles(files, label, mainFileId);
  }

  formatStatusLabel({ folderName, mainFileName, count, skippedCount }) {
    const parts = [];
    if (folderName) parts.push(`Папка "${folderName}"`);
    if (mainFileName) {
      parts.push(folderName ? `вибраний файл: "${mainFileName}"` : `Вибраний файл: "${mainFileName}"`);
    }

    const prefix = parts.length > 0 ? parts.join(", ") : "Проєкт";
    const skipped = skippedCount > 0 ? `   не вдалося прочитати: ${skippedCount}` : "";
    return `${prefix}:   C++ файлів ${count}${skipped}`;
  }

  async openFiles(files) {
    const filtered = (files || []).filter((f) => CPP_NAME.test(f.name));

    if (filtered.length === 0) {
      await this.loadProject([], "Файли");
      return;
    }

    let projectFiles = this.projectFiles;
    if (projectFiles.length > 0) {
      const seen = new Set(projectFiles.map((f) => this.getFileId(f)));
      const merged = [...projectFiles];
      for (const f of filtered) {
        const id = this.getFileId(f);
        if (!seen.has(id)) {
          seen.add(id);
          merged.push(f);
        }
      }
      projectFiles = merged;
    } else {
      projectFiles = filtered;
    }

    const mainId = filtered.length === 1 ? this.getFileId(filtered[0]) : null;
    const label = filtered.length === 1
      ? `Файл "${filtered[0].name}"`
      : `Файли (${filtered.length})`;
    const baseLabel = this.projectFiles.length > 0 && this.projectLabel
      ? this.projectLabel
      : label;

    await this.loadProject(projectFiles, baseLabel, mainId);
  }

  async processFiles(files, statusLabel = "", mainFileId = null) {
    if (this.viewer) this.viewer.reset();
    try {
      const cppFiles = (files || []).filter((f) => CPP_NAME.test(f.name));

      if (cppFiles.length === 0) {
        throw new Error("Папка порожня або не містить C++ файлів (.cpp, .h, .rc).");
      }

      if (this.status) this.status.textContent = `Обробка... (знайдено файлів: ${files.length})`;

      await this.analysis.finder(
        files,
        (msg) => {
          if (this.status) this.status.textContent = msg;
        },
        mainFileId
      );

      const resolvedMain =
        mainFileId && this.analysis.fileNodes.some((n) => n.id === mainFileId)
          ? mainFileId
          : null;

      if (this.status) {
        this.status.textContent = this.formatStatusLabel({
          folderName: this.folderName,
          mainFileName: this.mainFileName,
          count: this.analysis.cppFilesCount,
          skippedCount: this.analysis.skipped.length,
        });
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
