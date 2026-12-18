let sceneResolver = null;

export function setSceneAnchorResolver(resolver) {
  sceneResolver = resolver;
}

export function clearSceneAnchorResolver(resolver) {
  if (sceneResolver === resolver) sceneResolver = null;
}

export function resolveSceneAnchor(hash) {
  return sceneResolver ? sceneResolver(hash) : null;
}
