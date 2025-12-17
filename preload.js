const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Define APIs here later
});
