import { ModuleManager, Schema, Configurator } from '@versionzero/module-manager';

// Zambezi Web Services (zws)
//
// This example demonstrates a two-level command hierarchy built using selectors and selections.
//
// (See the "secret.js" example first for a simpler single-level command.)
//
// To make the command line nicer, the commands are normalized/serialized to kebab-case,
// which works because module names are converted to PascalCase internally.
//
// CommandModule will be our shared base class that shapes what "execution" looks like.
// We'll also add an inherited "region" field that will be set on the application

class CommandModule {
  static moduleInfo = {
    schema: new Schema()
      .selection()
      .property('region', Schema.inherit().required()),
    provides: 'Command'
  }

  execute() {
    throw new Error('override in subclass')
  }
}

class StorageSubcommand extends CommandModule {
  static moduleInfo = {
    schema: new Schema()
      .property('bucket', new Schema('string').required().meta('description', 'storage bucket')),
    provides: 'StorageSubcommand'
  }
}

class StorageListCommand extends StorageSubcommand {
  static moduleInfo = {
    name: 'ls',
    schema: new Schema()
      .property('prefix', new Schema('string').meta('description', 'storage prefix'))
      .property('recursive', new Schema('boolean').default(false).meta('flagHint', 'R').meta('description', 'list recursively'))

  }

  execute() {
    console.log(`${this.recursive? "recursively listing":"listing"} ${this.bucket} with ${this.prefix?? "no prefix"}`)
  }
}

class StorageGetCommand extends StorageSubcommand {
  static moduleInfo = {
    name: 'get',
    schema: new Schema().property('key', new Schema('string').required().meta('description', 'storage key'))
  }
  execute() {
    console.log(`getting ${this.key} from ${this.bucket}`)
  }
}

class StoragePutCommand extends StorageSubcommand {
  static moduleInfo = {
    name: 'put',
    schema: new Schema()
      .property('key', new Schema('string').required().meta('description', 'storage key'))
      .property('file', new Schema('string').required().validator('$file').meta('general').meta('description', 'file to store'))
  }
  execute() {
    console.log(`putting ${this.file} to ${this.key} in ${this.bucket}`);
  }
}

class StorageCommand extends CommandModule {
  static moduleInfo = {
    name: 'storage',
    schema: new Schema()
      .property('bandwidth', new Schema('number').default(500).validator( {$range: {min: 1, max: 1000}}).meta('description', 'storage bandwidth in Mbps'))
      .property('iops', new Schema('number').default(100).validator({$range: {min: 1, max: 10000}}).meta('description', 'storage IOPS'))
      .property('storageCommand', new Schema('StorageSubcommand')
        .normalizer('$kebab-case')
        .serializer('$kebab-case')
        .selector()
        .required()
        .meta('description', 'storage command')),
    provides: 'Command',

    definitions: [
      { ModuleClass: StorageListCommand, relative: true },
      { ModuleClass: StorageGetCommand, relative: true },
      { ModuleClass: StoragePutCommand, relative: true },
    ]
  }
  execute() {
    this.storageCommand.execute();
  }
}

class ComputeSubcommand extends CommandModule {
  static moduleInfo = {
    schema: new Schema()
      .property('cluster', new Schema('string').required().meta('description', 'compute cluster')),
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
    schema: new Schema()
      .property('image', new Schema('string').default('linux').required().meta('description', 'compute image name'))
      .property('architecture', new Schema('string').default('arm64').required().meta('description', 'compute architecture'))
  }
  execute() {
    console.log(`provisioning a ${this.image} on ${this.architecture} in ${this.cluster}`)
  }
}

class ComputeInstancesCommand extends ComputeSubcommand {
  static moduleInfo = {
    name: 'instances',
    schema: new Schema()
      .property('filter', new Schema('string').default('running').values(['running', 'stopped', 'all']).meta('description', 'list instances'))
  }
  execute() {
    console.log(`listing instances in ${this.cluster} with filter ${this.filter} and watch ${this.watch? "enabled":"disabled"}`)
  }
}

class ComputeCommand extends CommandModule {
  static moduleInfo = {
    name: 'compute',
    schema: new Schema()
      .property('computeCommand', new Schema('ComputeSubcommand')
        .normalizer('$kebab-case')
        .serializer('$kebab-case')
        .selector()
        .required()
        .meta('description', 'compute command'))
      .property('watch', new Schema('boolean').meta('advanced', true)),
    provides: 'Command',
    definitions: [
      { ModuleClass: ComputeCreateCommand, relative: true },
      { ModuleClass: ComputeDestroyCommand, relative: true },
      { ModuleClass: ComputeDescribeCommand, relative: true },
      { ModuleClass: ComputeProvisionCommand, relative: true },
      { ModuleClass: ComputeInstancesCommand, relative: true }
    ]
  }
  execute() {
    this.computeCommand.execute();
  }
}

class CloudApp {
  static moduleInfo = {
    name: 'zws',
    schema: new Schema()
      .property('region', new Schema('string').default('west-1').values(['west-1', 'west-2', 'east-1']).meta('description', 'cloud region'))
      .property('command', new Schema('Command').selector().required().meta('description', 'cloud command').normalizer('$kebab-case').serializer('$kebab-case'))
      .property('credentials', new Schema('object')
        .property('token', new Schema('string').required().meta('description', 'cloud security token'))
        .property('key', new Schema('string').required().meta('description', 'cloud security key'))
      ),
    definitions: [
      { ModuleClass: StorageCommand, relative: true },
      { ModuleClass: ComputeCommand, relative: true }
    ]
  }


  async main() {
    await this.command.execute();

  }
}

const context = (process.env.MODULE_MANAGER_TEST === 'true')?
  {
    // examples for unit testing...

    //argv: ['--region', 'west-2', '--ct=abc', '--ck=123', 'compute', '--watch', 'instances', '--cluster', 'fred', '--filter', 'all']
    argv: ['--region', 'west-2', '--ct', 'abc', '--ck', '123', 'storage', 'ls', '-Rb', 'z3://bucket']

    // The next one just adds --dump to the previous invocation.  Some notes about --dump:
    // 1. if you output to stdout, it exits immediately after printing (it's used for generating valid config files)
    // 2. you won't see internal or inherited fields, although they do exist if you were to inject them or implement init().
    // 3. likewise, it formats module instances as their assigned "input" names instead of trying to serialize the class instance.
    //argv: ['--dump', '-', '--region', 'west-2', '--ct', 'abc', '--ck', '123', 'storage', 'ls', '-Rb', 'z3://bucket']
  } : {}

try {
  // Enable --config and --dump options on the configurator.
  // In real applications, you will often want to create your own Configurator in order to
  // register additional configuration sources or define custom schema types and validators.
  const configurator = new Configurator({configEnabled: true, dumpEnabled: true})

  await new ModuleManager({configurator})
    .register(CloudApp)
    .run(context)
}
catch (error) {
  const message = error.cause?.message ? `${error.message} (${error.cause.message})` : error.message
  console.error(`${error.name}: ${message}`);
  process.exit(1);
}
