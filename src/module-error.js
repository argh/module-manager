
export class ModuleError extends Error {
  /**
   *
   * @param {string} message
   * @param {object} [data]
   */
  constructor(message, data) {
    super(message);
    this.data = data;
  }


}

export class TimeoutError extends ModuleError {}