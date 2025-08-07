import { toCamelCase, toPascalCase } from '@versionzero/configurator/utils';

export function getModuleSetting(ModuleClass, setting) {
  let currentClass = ModuleClass;

  while (currentClass) {

    let directProperty = `module${toPascalCase(setting)}`;
    let moduleProperty = toCamelCase(setting);

    let settingValue = currentClass[directProperty] ?? currentClass.moduleInfo?.[moduleProperty];

    if (settingValue) {
      return settingValue;
    }

    currentClass = Object.getPrototypeOf(currentClass);

    if (currentClass === Function.prototype || currentClass === null) {
      break;
    }
  }
  return undefined;
}