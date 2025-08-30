//import { ModuleManager} from '@versionzero/module-manager';
import { ModuleManager } from '../src/module-manager.js';
import { Configurator } from '@versionzero/configurator';

// Zambezi Web Services (zws)
//
// This example demonstrates a two-level command hierarchy built using selectors and selections.
//
// (See the "secret.js" example first for a simpler single-level command.)


// CommandModule will be our shared base class that shapes what "execution" looks like.
// We'll also add an inherited "region" field that will be set on the application but

class CommandModule {
  static moduleInfo = {
    configurables: [
      {field: 'region', type: 'string', description: 'cloud region', required: true, inherit: true}
    ],
    provides: 'Command'
  }

  execute() {
    throw new Error('override in subclass')
  }
}

class StorageSubcommand extends CommandModule {
  static moduleInfo = {
    configurables: [
      {field: 'bucket', type: 'string', description: 'storage bucket', required: true}
    ],
    provides: 'StorageSubcommand'
  }
}

class StorageListCommand extends StorageSubcommand {
  static moduleInfo = {
    name: 'ls',
    configurables: [
      {field: 'prefix', type: 'string', description: 'storage prefix'},
      {field: 'recursive', type: 'boolean', flagHint: 'R', default: false, description: 'list recursively' }
    ]
  }

  execute() {
    console.log(`listing ${this.bucket}`)
  }
}

class StorageGetCommand extends StorageSubcommand {
  static moduleInfo = {
    name: 'get',
    configurables: [
      {field: 'key', type: 'string', description: 'storage key', required: true},
    ]
  }
  execute() {
    console.log(`getting ${this.key} from ${this.bucket}`)
  }
}

class StoragePutCommand extends StorageSubcommand {
  static moduleInfo = {
    name: 'put',
    configurables: [
      {field: 'key', type: 'string', description: 'storage key', required: true},
      {field: 'file', type: 'string', general: true, description: 'file to store', required: true, validator: '$file'}
    ]
  }
  execute() {
    console.log(`putting ${this.file} to ${this.key} in ${this.bucket}`);
  }
}

class StorageCommand extends CommandModule {
  static moduleInfo = {
    name: 'storage',
    selections: [StorageListCommand, StorageGetCommand, StoragePutCommand],
    configurables: [
      {field: 'bandwidth', type: 'number', default: 500, validator: {$range: {min: 1, max: 1000}}, description: 'storage bandwidth in Mbps' },
      {field: 'iops', type: 'number', default: 100, validator: {$range: {min: 1, max: 10000}}, description: 'storage IOPS' },
      {field: 'storageCommand', type: 'StorageSubcommand', selector: true, description: 'storage command', required: true}
    ],
    provides: 'Command'
  }
  execute() {
    this.storageCommand.execute();
  }
}

class ComputeSubcommand extends CommandModule {
  static moduleInfo = {
    configurables: [
      {field: 'cluster', type: 'string', description: 'compute cluster', required: true}
    ],
    provides: 'ComputeSubcommand'
  }
}

class ComputeCreateCommand extends ComputeSubcommand {
  static moduleName = 'create'
  execute() {
    console.log(`creating ${this.cluster}`)
  }
}

class ComputeDestroyCommand extends ComputeSubcommand {
  static moduleName = 'destroy'
  execute() {
    console.log(`destroying ${this.cluster}`)
  }
}

class ComputeDescribeCommand extends ComputeSubcommand {
  static moduleName = 'describe'
  execute() {
    console.log(`describing ${this.cluster}`)
  }
}

class ComputeProvisionCommand extends ComputeSubcommand {
  static moduleInfo = {
    name: 'provision',
    configurables: [
      {field: 'image', type: 'string', description: 'compute image name', default: 'linux', required: true},
      {field: 'architecture', type: 'string', description: 'compute architecture', default: 'arm64', required: true}
    ]
  }
  execute() {
    console.log(`provisioning a ${this.image} on ${this.architecture} in ${this.cluster}`)
  }
}

class ComputeInstancesCommand extends ComputeSubcommand {
  static moduleInfo = {
    name: 'instances',
    configurables: [
      {field: 'filter', type: 'string', validator: {$in: ['running', 'stopped', 'all']}, default: 'running', description: 'list instances'}
    ]

  }
  execute() {
    console.log(`listing instances in ${this.cluster}`)
  }
}

class ComputeCommand extends CommandModule {
  static moduleInfo = {
    name: 'compute',
    selections: [ComputeCreateCommand, ComputeDestroyCommand, ComputeDescribeCommand, ComputeProvisionCommand, ComputeInstancesCommand],
    configurables: [
      {field: 'computeCommand', type: 'ComputeSubcommand', selector: true, description: 'compute command', required: true},
      {field: 'watch', type: 'boolean', advanced: true}
    ],
    provides: 'Command'
  }
  execute() {
    this.computeCommand.execute();
  }
}

class CloudApp {
  static moduleInfo = {
    name: 'zws',
    configurables: [
      {field: 'region', type: 'string', description: 'cloud region', default: 'west-1', validator: {$in: ['west-1', 'west-2', 'east-1']}},
      {field: 'command', type: 'Command', selector: true, required: true, description: 'cloud command'},
      {child: 'credentials', configurables: [
          {field: 'token', type: 'string', description: 'cloud security token', required: true},
          {field: 'key', type: 'string', description: 'cloud security key', required: true}
        ]
      }
    ],

    selections: [
      { selector: 'command', module: StorageCommand },
      { selector: 'command', module: ComputeCommand }
    ]
  }
  async main() {
    await this.command.execute();

  }
}


try {
  // Enable --config and --dump options on the configurator.
  // In real applications, you will often want to create your own Configurator in order to
  // register additional configuration sources or define custom schema types and validators.
  const configurator = new Configurator({configEnabled: true, dumpEnabled: true})

  await new ModuleManager({configurator})
    .register(CloudApp)
    .run({
      // comment out these context properties to use the actual environment and command line

      //argv: ['--region', 'west-2', '--ct=abc', '--ck=123', 'compute', 'instances', '--cluster', 'fred', '--filter', 'all']
      argv: ['--region', 'west-2', '--ct', 'abc', '--ck', '123', 'storage', 'ls', '-Rb', 'z3://bucket']

      // The next one just adds --dump to the previous invocation.  Some notes about --dump:
      // 1. if you output to stdout, it exits immediately after printing (it's used for generating valid config files)
      // 2. you won't see internal or inherited fields, although they do exist if you were to inject them or implement init().
      // 3. likewise, it formats module instances as their assigned "input" names instead of trying to serialize the class instance.
//      argv: ['--dump', '-', '--region', 'west-2', '--ct', 'abc', '--ck', '123', 'storage', 'ls', '-Rb', 'z3://bucket']
    });
}
catch (error) {
  console.error(`${error.name}: ${error.message}`);
  process.exit(1);
}
