export function guessModuleConfigurables(ClassConstructor) {
  const fields = [];
  const processedFields = new Set();

  // Helper function to parse class source for field declarations and assignments
  function parseClassFields(classSource) {
    const fieldAssignments = [];

    // Parse class field declarations (class Test { foo = "hi"; bar = 123; })
    const classFieldRegex = /^\s*(\w+)\s*=\s*([^;,\n}]+)/gm;
    let match;

    while ((match = classFieldRegex.exec(classSource)) !== null) {
      const fieldName = match[1];
      const valueStr = match[2].trim();

      // Skip if it's a private field (starts with underscore or #)
      if (fieldName.startsWith('_') || fieldName.startsWith('#')) {
        continue;
      }

      // Skip constructor, methods, getters, setters
      if (fieldName === 'constructor' ||
          classSource.includes(`${fieldName}(`) ||
          classSource.includes(`get ${fieldName}`) ||
          classSource.includes(`set ${fieldName}`)) {
        continue;
      }

      const type = determineTypeFromValue(valueStr);
      fieldAssignments.push({field: fieldName, type});
    }

    return fieldAssignments;
  }

  // Helper function to parse constructor source for field assignments
  function parseConstructorFields(constructorSource) {
    const fieldAssignments = [];

    // Match this.field = value patterns
    const assignmentRegex = /this\.(\w+)\s*=\s*([^;,\n}]+)/g;
    let match;

    while ((match = assignmentRegex.exec(constructorSource)) !== null) {
      const fieldName = match[1];
      const valueStr = match[2].trim();

      // Skip if it's a private field (starts with underscore)
      if (fieldName.startsWith('_')) {
        continue;
      }

      const type = determineTypeFromValue(valueStr);
      fieldAssignments.push({field: fieldName, type});
    }

    return fieldAssignments;
  }

  // Helper function to determine type from assignment value string
  function determineTypeFromValue(valueStr) {
    if (valueStr === 'null' || valueStr === 'undefined') {
      return null;
    }
    else if (valueStr === 'true' || valueStr === 'false') {
      return 'boolean';
    }
    else if (/^['"`].*['"`]$/.test(valueStr)) {
      return 'string';
    }
    else if (/^-?\d+(\.\d+)?$/.test(valueStr)) {
      return 'number';
    }
    else if (valueStr === '[]') {
      return 'array';
    }
    else if (valueStr === '{}') {
      return 'object';
    }
    else if (valueStr.includes('new Date')) {
      return 'date';
    }
    else if (valueStr.includes('new Array') || valueStr.includes('Array(')) {
      return 'array';
    }
    else if (valueStr.includes('new Object') || valueStr.includes('Object(')) {
      return 'object';
    }
    return null;
  }

  // Helper function to check if a field is writable
  function isWritableField(obj, fieldName) {
    const descriptor = Object.getOwnPropertyDescriptor(obj, fieldName);
    if (!descriptor) {
      return true;
    } // Default behavior for regular properties

    // Check if it's a setter-only property or has a setter
    if (descriptor.set && !descriptor.get) {
      return true;
    }
    if (descriptor.set && descriptor.get) {
      return true;
    }

    // Check if it's a regular writable property
    return descriptor.writable !== false;
  }

  // Process the class hierarchy
  let currentClass = ClassConstructor;

  while (currentClass && currentClass.name) {
    try {
      const classSource = currentClass.toString();

      // Parse class field declarations (e.g., class Test { foo = "hi" })
      const classFields = parseClassFields(classSource);

      // Parse constructor assignments (e.g., this.bar = "hello")
      const constructorFields = parseConstructorFields(classSource);

      // Combine all fields from this class level
      const allFields = [...classFields, ...constructorFields];

      // Add fields from this level of the hierarchy
      allFields.forEach(({field, type}) => {
        if (!processedFields.has(field)) {
          processedFields.add(field);

          // Check if the field is writable by examining prototype
          const isWritable = isWritableField(currentClass.prototype, field);

          if (isWritable) {
            const fieldObj = {field};
            if (type) {
              fieldObj.type = type;
            }
            fields.push(fieldObj);
          }
        }
      });

      // Check for getter/setter pairs on prototype
      const prototypeProps = Object.getOwnPropertyNames(currentClass.prototype);
      prototypeProps.forEach(prop => {
        if (prop === 'constructor' || prop.startsWith('_') || processedFields.has(prop)) {
          return;
        }

        const descriptor = Object.getOwnPropertyDescriptor(currentClass.prototype, prop);
        if (descriptor && descriptor.set) {
          processedFields.add(prop);

          // Try to infer type from getter if available
          let type = null;
          if (descriptor.get) {
            try {
              const getterSource = descriptor.get.toString();
              // Simple pattern matching for return statements
              if (getterSource.includes('return ""') || getterSource.includes("return ''")) {
                type = 'string';
              }
              else if (getterSource.includes('return 0') || getterSource.includes('return 1')) {
                type = 'number';
              }
              else if (getterSource.includes('return true') || getterSource.includes('return false')) {
                type = 'boolean';
              }
              else if (getterSource.includes('return []')) {
                type = 'array';
              }
              else if (getterSource.includes('return {}')) {
                type = 'object';
              }
            }
            catch (e) {
              // Ignore parsing errors
            }
          }

          const fieldObj = {field: prop};
          if (type) {
            fieldObj.type = type;
          }
          fields.push(fieldObj);
        }
      });

    }
    catch (error) {
      // Skip this class if we can't analyze it
      console.warn(`Could not analyze class ${currentClass.name}:`, error.message);
    }

    // Move up the prototype chain
    currentClass = Object.getPrototypeOf(currentClass);
  }

  return fields;
}