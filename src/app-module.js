"use strict";
import { EventEmitter } from 'node:events';
import { setTimeout } from 'node:timers/promises';

/**
 * @module AppModule
 * Provides application-level services, including a logger and a shutdown signal.
 */

export class AppModule extends EventEmitter
{
  static get moduleInfo() {
    return {
      name: 'app',
      configurables: [
        {field: 'devMode', type: 'boolean', hidden: true},
        {field: 'tickRate', type: 'number', default: 30000, hidden: true, advanced: true},
        {field: 'logger', type: 'Logger', internal: true},
        {field: 'moduleManager', type: 'ModuleManager', internal: true, required: true}
      ],
      inject: true,
      isMain: true
    }
  }
  logger = new DummyLogger();
  tickRate = 30000;
  devMode = false;
  running = false;
  /** @type {ModuleManager} */
  moduleManager = null;

  constructor() {
    super({captureRejections: true});

    this.hooksEnabled = true;
  }

  async init() {
    // properties were injected, but let's check what the logger was set to...
    if (this.logger) {
      if (!this.logger.log
      || !this.logger.info
      || !this.logger.warn
      || !this.logger.error
      || !this.logger.fatal
      ) {
        throw new Error('AppModule logger must implement log, info, warn, error, and fatal methods');
      }
    }
  }

  async _tick() {
    // if you don't want to implement main, you can override this to have it called periodically
  }

  async start() {
    const signal = this.moduleManager.abortController.signal;
    if (this.running || signal.aborted) {
      return;
    }
    this.running = true;
    // noinspection ES6MissingAwait
    (async () => {
      try {
        while (!signal.aborted) {
          await this._tick();
          await setTimeout(this.tickRate, null, {signal});
        }
      }
      catch (error) {
        if (error.name !== 'AbortError') {
          this.moduleManager.fatal(error, 1);
        }
      }
    })();
  }

  async main() {
    if (this._mainPromise) {
      return this._mainPromise;
    }
    this._mainPromise = new Promise((resolve) => {
      const signal = this.moduleManager.abortController.signal;
      if (signal.aborted) {
        resolve();
      }
      else {
        signal.addEventListener('abort', resolve, {once: true});
      }
    })
      .finally(() => {
        delete this._mainPromise;
      })
    return this._mainPromise;
  }

  /**
   * Lifecycle stop hook
   */
  async stop() {
    if (this.running) {
      this.running = false;

      const signal = this.moduleManager.abortController.signal;

      if (!signal.aborted) {
        signal.abort();
      }
    }
    if (this._mainPromise) {
      return this._mainPromise;
    }
  }

  /**
   * Lifecycle terminate hook.
   *
   * The "main" module is the last to terminate, so it can set the process exit code.
   */
  async terminate(exitCode = 0, error) {
    if (error) {
      this.logger.fatal({error}, 'Application terminated with error');
      process.exit(exitCode);
    }
    else {
      this.logger.info('Application terminated');
      process.exit(exitCode);
    }
  }

  _handleUncaughtException(error) {
    if (error && !(error instanceof Error)) {
      error = new Error(error.toString());
    }
    this.logger.fatal({error}, 'Uncaught exception');
    this.moduleManager?.fatal(1, error);
  }

  _handleUnhandledRejection(error, promise) {
    if (error && !(error instanceof Error)) {
      error = new Error(error.toString());
    }
    this.logger.fatal({error, promise}, 'Unhandled rejection');
    this.moduleManager?.fatal(1, error);
  }

  _handleExitSignal(signal) {
    this.logger.info(`[${signal}]`);
    this.moduleManager?.done(0);
  }
  _handleReloadSignal(signal) {
    this.logger.info(`[${signal}]`);

    this.moduleManager.reload()
        .then(() => {
          this.logger.info('re-initialization succeeded');
        })
        .catch(error => {
          this.logger.fatal({error}, 're-initialization failed');
          this.moduleManager.fatal(1, error);
        })
  }

  set hooksEnabled(value) {
    if (value) {
      this.enableHooks();
    }
    else {
      this.disableHooks();
    }
  }
  get hooksEnabled() {
    return this._hooksEnabled;
  }

  disableHooks() {
    if (!this._hooksEnabled) {
      return;
    }
    this._hooksEnabled = false;

    process.removeListener('unhandledRejection', this._unhandledRejectionHandler);
    delete this._unhandledRejectionHandler;

    process.removeListener('uncaughtException', this._uncaughtExceptionHandler);
    delete this._uncaughtExceptionHandler;

    process.removeListener('SIGINT', this._sigintHandler);
    delete this._sigintHandler;

    process.removeListener('SIGTERM', this._sigtermHandler);
    delete this._sigtermHandler;

    process.removeListener('SIGQUIT', this._sigquitHandler);
    delete this._sigquitHandler;

    process.removeListener('SIGHUP', this._sighupHandler);
    delete this._sighupHandler;

  }

  enableHooks() {
    if (this._hooksEnabled) {
      return;
    }
    this._hooksEnabled = true;

    this._uncaughtExceptionHandler = this._handleUncaughtException.bind(this);
    process.on('uncaughtException', this._uncaughtExceptionHandler);

    this._unhandledRejectionHandler = this._handleUnhandledRejection.bind(this);
    process.on('unhandledRejection', this._unhandledRejectionHandler);

    this._sigintHandler = this._handleExitSignal.bind(this);
    process.on('SIGINT', this._sigintHandler);

    this._sigtermHandler = this._handleExitSignal.bind(this);
    process.on('SIGTERM', this._sigtermHandler);

    this._sigquitHandler = this._handleExitSignal.bind(this);
    process.on('SIGQUIT', this._sigquitHandler);

    this._sighupHandler = this._handleReloadSignal.bind(this);
    process.on('SIGHUP', this._sighupHandler);
  }
}

class DummyLogger {
  log(...args) {
    console.log(...args);
  }
  info(...args) {
    console.log(...args);
  }
  warn(...args) {
    console.warn('warning:', ...args);
  }
  error(...args) {
    console.error('error:', ...args);
  }
  fatal(...args) {
    console.error('fatal:', ...args);
  }
}

