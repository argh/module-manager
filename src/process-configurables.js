import { deepMerge, toCamelCase, toKebabCase } from '@versionzero/configurator/utils';
import { getModuleSetting } from './get-module-setting.js';
import { ModuleError } from './module-error.js';


export function processConfigurables(schema, configurables) {
  for (let configurable of configurables) {
    let c = {...configurable};

    if (configurable.field) {
      if (!configurable.type) {
        c.type = 'string';
      }
      else if (typeof configurable.type === 'function') {
        const moduleName = toKebabCase(getModuleSetting(configurable.type, 'name') ?? configurable.type?.name);

        if (!moduleName) {
          throw new ModuleError('configurable module type needs a name')
        }
        c.type = moduleName;
      }
      else {
        if (configurable.type.startsWith('[') && configurable.type.endsWith(']')) {
          const arrayType = toKebabCase(configurable.type.substring(1, configurable.type.length - 1).trim() || 'string');
          c.type = `[${arrayType}]`;
        }
        else {
          c.type = toKebabCase(configurable.type);
        }
      }

      schema.field(configurable.field, c)

//      if (configurable.type === 'module') {
//        dependencies.add(configurable.moduleName ?? toKebabCase(configurable.field));
//      }
    }
    else if (configurable.child) {
      let childSchema = schema.child(configurable.child, configurable);
      processConfigurables(childSchema, configurable.configurables);
    }
    // todo - handle errors and weird values
  }
//  return dependencies;
}