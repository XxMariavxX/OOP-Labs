export class Manager {
  constructor(analysis, viewer) {
    this.analysis = analysis;
    this.viewer = viewer;

    this.folderInput = document.getElementById("folderInput");
    this.status = document.getElementById("status");
    this.mainFileSelect = document.getElementById("mainFileSelect");

    this.initEv();
  }

  initEv() {
    this.initPicker();

    if (this.mainFileSelect) {
      this.mainFileSelect.addEventListener("change", (e) => {
        const value = e.target.value;
        if (this.viewer) this.viewer.setMainFile(value === "" ? null : value);
      });
    }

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

        const folderName = files.length > 0 && files[0].webkitRelativePath
          ? files[0].webkitRelativePath.split("/")[0]
          : (files.length > 0 ? files[0].name : "");

        await this.processFiles(files, folderName);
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

      await this.processFiles(files, dirHandle.name);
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

  async processFiles(files, folderName = "") {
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

      if (this.mainFileSelect) {
        this.mainFileSelect.innerHTML = "";
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Головний файл (.cpp)";
        placeholder.disabled = true;
        placeholder.selected = true;
        this.mainFileSelect.appendChild(placeholder);

        const cppNodes = (this.analysis.fileNodes || [])
          .filter((n) => /\.cpp$/i.test(n.name))
          .slice()
          .sort((a, b) => String(a.name).localeCompare(String(b.name)));
        for (const node of cppNodes) {
          const option = document.createElement("option");
          option.value = node.id;
          option.textContent = node.name;
          this.mainFileSelect.appendChild(option);
        }
        this.mainFileSelect.disabled = false;
        this.mainFileSelect.value = "";
      }

      if (this.status) {
        this.status.textContent = `Папка "${folderName}":   C++ файлів ${this.analysis.cppFilesCount}`;
      }

      if (this.viewer) {
        this.viewer.render(this.analysis.fileNodes);
      }
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (this.status) {
        this.status.textContent = `Помилка: ${message}`;
      }
      if (this.viewer) this.viewer.reset();
      if (this.mainFileSelect) {
        this.mainFileSelect.innerHTML = "";
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Головний файл (.cpp)";
        placeholder.disabled = true;
        placeholder.selected = true;
        this.mainFileSelect.appendChild(placeholder);
        this.mainFileSelect.disabled = true;
        this.mainFileSelect.value = "";
      }
      console.error("processFiles error:", err);
    }
  }
}