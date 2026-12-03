const CPP_NAME = /\.(cpp|h|rc)$/i;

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
    this.folderName = "";
    this.pendingMain = null;
    this.requestId = 0;

    this.initEv();
  }

  getFileId(file) {
    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, "/");
    const parts = rel.split("/");
    return parts.length > 1 ? parts.slice(1).join("/") : parts[0];
  }

  initEv() {
    if (this.pickBtn) {
      this.pickBtn.addEventListener("click", () => this.folderInput.click());
    }
    if (this.pickFileBtn) {
      this.pickFileBtn.addEventListener("click", () => this.fileInput.click());
    }

    if (this.folderInput) {
      this.folderInput.addEventListener("change", (e) => this.onFolderChange(e));
    }
    if (this.fileInput) {
      this.fileInput.addEventListener("change", (e) => this.onFileChange(e));
    }
  }

  async onFolderChange(e) {
    const files = Array.from(e.target.files || []).filter((f) => CPP_NAME.test(f.name));
    e.target.value = "";
    const root = this.rootName(files);
    await this.openProject(files, root || "Файли");
  }

  async onFileChange(e) {
    const file = (e.target.files || [])[0];
    e.target.value = "";
    if (!file) return;
    if (!CPP_NAME.test(file.name)) {
      this.setStatus("Оберіть файл з розширенням .cpp, .h або .rc.");
      return;
    }
    await this.openMainFile(file);
  }

  rootName(files) {
    const withPath = files.find((f) => f.webkitRelativePath);
    return withPath ? withPath.webkitRelativePath.split("/")[0] : "";
  }

  async openProject(files, folderName) {
    this.projectFiles = files;
    this.folderName = folderName;

    const pending = this.pendingMain;
    this.pendingMain = null;
    let mainPath = null;
    let note = "";
    if (pending) {
      const match = this.findInProject(pending);
      if (match) mainPath = this.getFileId(match);
      else note = ` Файл "${pending.name}" не знайдено у цій папці.`;
    }

    await this.processFiles(files, mainPath, note);
  }

  async openMainFile(file) {
    const descriptor = {
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
    };
    const match = this.findInProject(descriptor);

    if (match) {
      this.pendingMain = null;
      await this.processFiles(this.projectFiles, this.getFileId(match));
      return;
    }

    this.requestId += 1;
    this.viewer.reset();
    this.pendingMain = descriptor;
    this.setStatus(
      `Щоб побудувати схему для "${file.name}", відкрийте кнопкою "Проєкт" папку, в якій лежить цей файл.`
    );
  }

  findInProject(descriptor) {
    const list = this.projectFiles;
    const exact = list.find(
      (f) =>
        f.name === descriptor.name &&
        f.size === descriptor.size &&
        f.lastModified === descriptor.lastModified
    );
    if (exact) return exact;

    const lower = descriptor.name.toLowerCase();
    const sameName = list.filter((f) => f.name.toLowerCase() === lower);
    return sameName.length === 1 ? sameName[0] : null;
  }

  setStatus(text) {
    if (this.status) this.status.textContent = text;
  }

  formatStatus(result) {
    const main = result.fileNodes.find((n) => n.isMain);
    let text = `Папка "${this.folderName}": C++ файлів ${result.cppFilesCount}, модулів ${result.modulesCount}`;
    if (main) text += `, головний модуль: "${main.name}"`;
    if (result.skipped.length > 0) text += `, не вдалося прочитати: ${result.skipped.length}`;
    return text;
  }

  async processFiles(files, mainPath = null, note = "") {
    const requestId = ++this.requestId;
    this.viewer.reset();

    if (files.length === 0) {
      this.setStatus("Папка порожня або не містить C++ файлів (.cpp, .h, .rc).");
      return;
    }

    this.setStatus("Обробка...");
    try {
      const result = await this.analysis.finder(
        files,
        (msg) => {
          if (requestId === this.requestId) this.setStatus(msg);
        },
        mainPath
      );
      if (requestId !== this.requestId) return;
      this.setStatus(this.formatStatus(result) + note);
      this.viewer.render(result.fileNodes);
    } catch (err) {
      if (requestId !== this.requestId) return;
      const message = err && err.message ? err.message : String(err);
      this.setStatus(`Помилка: ${message}`);
      this.viewer.reset();
      console.error("processFiles error:", err);
    }
  }
}