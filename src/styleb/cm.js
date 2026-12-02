import * as THREE from 'three';

// Style B writes its colours as they should appear on screen: no colour
// management. Imported first by every module that makes a THREE.Color, so the
// colours made while the modules load are not converted either.
THREE.ColorManagement.enabled = false;
