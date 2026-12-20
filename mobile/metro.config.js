const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// Izinkan Metro membaca tema bersama di ../shared
module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [path.resolve(__dirname, '../shared')],
});
