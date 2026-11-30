const CPP_NAME = /\.(cpp|h|hpp|cc|cxx|rc)$/i;

export class Manager {
  constructor(analysis, viewer) {
    this.analysis = analysis;
    this.viewer = viewer;

    this.folderInput = document.getElementById("folderInput");
    this.status = document.getElementById("status");
    this.pickBtn = document.getElementById("pickBtn");
    this.mainSelect = document.getElementById("mainFileSelect");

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

    if (this.mainSelect) {
      this.mainSelect.addEventListener("change", () => {
        this.showMain(this.mainSelect.value || null);
      });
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
  }

  async loadProject(files, label) {
    if (this.status) this.status.textContent = "Читання файлів...";
    if (this.viewer) this.viewer.reset();

    if (files.length === 0) {
      this.projectFiles = [];
      this.mainSelect.hidden = true;
      if (this.status) this.status.textContent = "Не обрано жодного C++ файлу";
      return;
    }

    this.projectFiles = files;
    this.projectLabel = label;

    const sorted = [...files].sort((a, b) =>
      this.getFileId(a).localeCompare(this.getFileId(b))
    );

    this.mainSelect.innerHTML = "";
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "Вся папка";
    this.mainSelect.appendChild(all);
    for (const f of sorted) {
      const option = document.createElement("option");
      option.value = this.getFileId(f);
      option.textContent = option.value;
      this.mainSelect.appendChild(option);
    }
    this.mainSelect.value = "";
    this.mainSelect.hidden = false;

    await this.showMain(null);
  }

  async showMain(mainId) {
    const label = mainId
      ? `${this.projectLabel}, головний: "${mainId}"`
      : this.projectLabel;
    await this.processFiles(this.projectFiles, label, mainId);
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
        const skipped = this.analysis.skipped.length
          ? `   не вдалося прочитати: ${this.analysis.skipped.length}`
          : "";
        this.status.textContent = `${statusLabel || "Проєкт"}:   C++ файлів ${this.analysis.cppFilesCount}${skipped}`;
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
