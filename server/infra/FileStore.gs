/** One JSON file per kind in the owner's Drive. The file id is remembered in Script Properties (file_<kind>). */
const FileStore = {
  read(kind) {
    const file = this.find(kind);
    return file ? file.getBlob().getDataAsString('UTF-8') : null;
  },
  write(kind, json) {
    let file = this.find(kind);
    if (file) {
      file.setContent(json);
    } else {
      file = DriveApp.createFile(Config.FILE_PREFIX + kind + '.json', json, MimeType.PLAIN_TEXT);
      Config.props().setProperty('file_' + kind, file.getId());
    }
  },
  find(kind) {
    const id = Config.props().getProperty('file_' + kind);
    if (!id) return null;
    try {
      const file = DriveApp.getFileById(id);
      return file.isTrashed() ? null : file;
    } catch (e) {
      return null;
    }
  }
};
