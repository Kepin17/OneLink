/**
 * @format
 */

import { AppRegistry } from 'react-native';
import App from './App';
import { ShareScreen } from './Links';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('OneLinkShare', () => ShareScreen); // panel dari menu Bagikan (LinkActivity di Links.kt)
