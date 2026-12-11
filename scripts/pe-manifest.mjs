/**
 * Minimal PE resource manifest reader/patcher for the Windows EXE build.
 *
 * Windows reads the RT_MANIFEST resource to decide the UAC level. Node's
 * official node.exe contains an asInvoker manifest. RC0-ADMIN-MANIFEST patches
 * the packaged EXE to requireAdministrator so Windows shows the standard UAC
 * prompt on double-click; the helper still supports asInvoker for test-only
 * copies used by automated functional verification, and for inspecting older
 * binaries. The new manifest must fit in the existing .rsrc padding (it does for
 * the official x64 node.exe); the build fails rather than corrupting the binary.
 */

function peSections(buffer) {
  const pe = buffer.readUInt32LE(0x3c);
  if (buffer.toString('latin1', pe, pe + 4) !== 'PE\u0000\u0000') {
    throw new Error('not a PE file');
  }
  const coff = pe + 4;
  const sectionCount = buffer.readUInt16LE(coff + 2);
  const optionalSize = buffer.readUInt16LE(coff + 16);
  const optional = coff + 20;
  const magic = buffer.readUInt16LE(optional);
  if (magic !== 0x10b && magic !== 0x20b) throw new Error(`unknown PE optional-header magic ${magic}`);
  const dataDirectory = optional + (magic === 0x20b ? 112 : 96);
  const resourceRva = buffer.readUInt32LE(dataDirectory + 2 * 8);
  const resourceSize = buffer.readUInt32LE(dataDirectory + 2 * 8 + 4);
  const sections = [];
  const table = optional + optionalSize;
  for (let i = 0; i < sectionCount; i += 1) {
    const entry = table + i * 40;
    sections.push({
      name: buffer.toString('latin1', entry, entry + 8).replace(/\0+$/, ''),
      virtualSize: buffer.readUInt32LE(entry + 8),
      virtualAddress: buffer.readUInt32LE(entry + 12),
      rawSize: buffer.readUInt32LE(entry + 16),
      rawPointer: buffer.readUInt32LE(entry + 20)
    });
  }
  return {resourceRva, resourceSize, sections};
}

function rvaToOffset(pe, rva) {
  for (const section of pe.sections) {
    if (rva >= section.virtualAddress && rva < section.virtualAddress + section.virtualSize) {
      return section.rawPointer + (rva - section.virtualAddress);
    }
  }
  throw new Error(`RVA 0x${rva.toString(16)} is outside every PE section`);
}

function resourceEntries(buffer, pe, directoryRva) {
  const base = rvaToOffset(pe, directoryRva);
  const named = buffer.readUInt16LE(base + 12);
  const ids = buffer.readUInt16LE(base + 14);
  const entries = [];
  for (let i = 0; i < named + ids; i += 1) {
    const entry = base + 16 + i * 8;
    const name = buffer.readUInt32LE(entry);
    const child = buffer.readUInt32LE(entry + 4);
    entries.push({
      name: name & 0x7fffffff,
      isString: Boolean(name & 0x80000000),
      child: child & 0x7fffffff,
      isDirectory: Boolean(child & 0x80000000)
    });
  }
  return entries;
}

export function setVersionInfo(buffer, version) {
  const pe = peSections(buffer);
  const type = resourceEntries(buffer, pe, pe.resourceRva).find(entry => !entry.isString && entry.name === 16);
  if (!type?.isDirectory) throw new Error('PE has no RT_VERSION resource');
  const names = resourceEntries(buffer, pe, pe.resourceRva + type.child);
  if (names.length !== 1 || !names[0].isDirectory) throw new Error('Unexpected version resource names');
  const languages = resourceEntries(buffer, pe, pe.resourceRva + names[0].child);
  if (languages.length !== 1 || languages[0].isDirectory) throw new Error('Unexpected version resource languages');
  const entry = rvaToOffset(pe, pe.resourceRva) + languages[0].child;
  const offset = rvaToOffset(pe, buffer.readUInt32LE(entry));
  const capacity = buffer.readUInt32LE(entry + 4);
  const align = bytes => Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4)]);
  function block(key, value, children = [], type = 0) {
    const header = align(Buffer.concat([Buffer.alloc(6), Buffer.from(key + '\0', 'utf16le')]));
    const bytes = Buffer.concat([header, align(value), ...children]);
    bytes.writeUInt16LE(bytes.length, 0);
    bytes.writeUInt16LE(type ? value.length / 2 : value.length, 2);
    bytes.writeUInt16LE(type, 4);
    return bytes;
  }
  const [major, minor, patch] = version.split(/[.-]/).map(Number);
  const fixed = Buffer.alloc(52);
  [0xfeef04bd, 0x10000, major * 65536 + minor, patch * 65536,
    major * 65536 + minor, patch * 65536, 0x3f, 0, 0x40004, 1].forEach(
    (value, index) => fixed.writeUInt32LE(value, index * 4)
  );
  const strings = Object.entries({
    CompanyName: 'LiveMemory',
    FileDescription: 'LiveMemory livestream memory',
    FileVersion: version,
    OriginalFilename: 'LiveMemory.exe',
    ProductName: 'LiveMemory',
    ProductVersion: version
  }).map(([key, value]) => block(key, Buffer.from(value + '\0', 'utf16le'), [], 1));
  const translation = Buffer.from([0x09, 0x04, 0xb0, 0x04]);
  const resource = block('VS_VERSION_INFO', fixed, [
    block('StringFileInfo', Buffer.alloc(0), [block('040904b0', Buffer.alloc(0), strings, 1)], 1),
    block('VarFileInfo', Buffer.alloc(0), [block('Translation', translation)], 1)
  ]);
  if (resource.length > capacity) throw new Error('LiveMemory VERSIONINFO exceeds the upstream resource size');
  buffer.fill(0, offset, offset + capacity);
  resource.copy(buffer, offset);
  buffer.writeUInt32LE(resource.length, entry + 4);
}

/** @returns {{text:string,dataOffset:number,dataEntryOffset:number,capacity:number,sectionEnd:number}} */
export function readManifest(buffer) {
  const pe = peSections(buffer);
  if (!pe.resourceRva) throw new Error('PE has no resource directory');
  const root = resourceEntries(buffer, pe, pe.resourceRva);
  const type = root.find((entry) => !entry.isString && entry.name === 24);
  if (!type) throw new Error('PE has no RT_MANIFEST (24) resource');
  const names = resourceEntries(buffer, pe, pe.resourceRva + type.child);
  if (names.length === 0 || !names[0].isDirectory) throw new Error('manifest resource has no name entry');
  const languages = resourceEntries(buffer, pe, pe.resourceRva + names[0].child);
  const language = languages.find((entry) => !entry.isDirectory);
  if (!language) throw new Error('manifest resource has no language entry');
  const dataEntryOffset = rvaToOffset(pe, pe.resourceRva) + language.child;
  const dataRva = buffer.readUInt32LE(dataEntryOffset);
  const size = buffer.readUInt32LE(dataEntryOffset + 4);
  const dataOffset = rvaToOffset(pe, dataRva);
  const section = pe.sections.find((item) => (
    dataRva >= item.virtualAddress && dataRva < item.virtualAddress + item.virtualSize
  ));
  if (!section) throw new Error('manifest data is outside every section');
  const sectionEnd = section.rawPointer + section.rawSize;
  return {
    text: buffer.toString('utf8', dataOffset, dataOffset + size).replace(/^\uFEFF/, ''),
    dataOffset,
    dataEntryOffset,
    size,
    capacity: sectionEnd - dataOffset,
    sectionEnd
  };
}

/**
 * Replace the requestedExecutionLevel and write the manifest back in place.
 * @returns {string} the new manifest text
 */
export function setManifestLevel(buffer, level) {
  if (!['asInvoker', 'highestAvailable', 'requireAdministrator'].includes(level)) {
    throw new Error(`unsupported manifest level ${level}`);
  }
  const manifest = readManifest(buffer);
  if (!/level="(?:asInvoker|highestAvailable|requireAdministrator)"/.test(manifest.text)) {
    throw new Error('manifest has no requestedExecutionLevel level attribute');
  }
  const text = manifest.text.replace(
    /level="(?:asInvoker|highestAvailable|requireAdministrator)"/,
    `level="${level}"`
  );
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length > manifest.capacity) {
    throw new Error(`new manifest (${bytes.length} bytes) does not fit in resource padding (${manifest.capacity})`);
  }
  bytes.copy(buffer, manifest.dataOffset);
  buffer.writeUInt32LE(bytes.length, manifest.dataEntryOffset + 4);
  return text;
}

export function manifestLevel(buffer) {
  const text = readManifest(buffer).text;
  const match = /level="(asInvoker|highestAvailable|requireAdministrator)"/.exec(text);
  return match ? match[1] : null;
}

export const __internal = {peSections, rvaToOffset, resourceEntries};
