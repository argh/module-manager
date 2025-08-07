export function getModuleConfigurables(ModuleClass) {
  let currentClass = ModuleClass;

  let configurableMap = new Map();

  while (currentClass) {

    let classConfigurables = currentClass['moduleConfigurables'] ?? currentClass.moduleInfo?.['configurables'];

    if (classConfigurables && classConfigurables.length) {
      for (let configurable of classConfigurables.reverse()) {
        let key;
        if (configurable.field) {
          key = `field:${configurable.field}`;
        }
        else if (configurable.child) {
          key = `child:${configurable.child}`;
        }

        if (key) {
          if (!configurableMap.has(key)) {
            configurableMap.set(key, configurable);
          }
        }
      }
    }
    currentClass = Object.getPrototypeOf(currentClass);

    if (currentClass === Function.prototype || currentClass === null) {
      break;
    }
  }

  let configurables = [...configurableMap.values()];

  return configurables.length ? configurables.reverse() : undefined;
}