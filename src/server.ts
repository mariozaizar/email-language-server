import * as process from 'node:process';
import { buildCodeActions } from './codeActions.js';
import {
  CMD_GENERATE_DELIVERY_REPORT,
  CMD_PREVIEW_IN_BROWSER,
  CMD_SAVE_ATTACHMENT,
  executeGenerateDeliveryReport,
  executePreviewInBrowser,
  executeSaveAttachment,
} from './commands.js';
import { buildDocumentHover, DEFAULT_LSP_INLINE_IMAGE_FORMATS } from './hoverHelpers.js';
import { LspTransport } from './lspTransport.js';
import { MessageType, type JsonRpcRequest, type Position, type Range } from './lspTypes.js';
import {
  buildDocumentSymbols,
  buildFoldingRanges,
  buildTemplateCompletions,
  findWorkspaceMessageIds,
} from './navigation.js';

export interface EmailLsSettings {
  hover: {
    enabled: boolean;
    inlineImages: boolean;
    inlineImageFormats: string[];
  };
  preview: {
    allowRemoteImages: boolean;
  };
}

interface InitializeParams {
  rootUri?: string | null;
  rootPath?: string | null;
  workspaceFolders?: Array<{ uri: string; name: string }> | null;
  initializationOptions?: Partial<EmailLsSettings> | null;
}

interface TextDocumentItem {
  uri: string;
  text: string;
}

interface DidOpenParams {
  textDocument: TextDocumentItem;
}

interface DidChangeParams {
  textDocument: { uri: string };
  contentChanges: Array<{ text: string }>;
}

interface DidCloseParams {
  textDocument: { uri: string };
}

interface TextDocumentParams {
  textDocument: { uri: string };
}

interface TextDocumentPositionParams {
  textDocument: { uri: string };
  position: Position;
}

interface CodeActionParams {
  textDocument: { uri: string };
  range: Range;
}

interface ExecuteCommandParams {
  command: string;
  arguments?: unknown[];
}

interface WorkspaceSymbolParams {
  query?: string;
}

const documents = new Map<string, string>();
let workspaceRoots: string[] = [];
let settings: EmailLsSettings = {
  hover: {
    enabled: true,
    inlineImages: true,
    inlineImageFormats: [...DEFAULT_LSP_INLINE_IMAGE_FORMATS],
  },
  preview: { allowRemoteImages: false },
};
let shutdownRequested = false;

function mergeSettings(raw: unknown): void {
  if (!raw || typeof raw !== 'object') {
    return;
  }
  const obj = raw as Record<string, unknown>;
  const hover = obj.hover as Record<string, unknown> | undefined;
  if (hover && typeof hover.enabled === 'boolean') {
    settings.hover.enabled = hover.enabled;
  }
  if (hover && typeof hover.inlineImages === 'boolean') {
    settings.hover.inlineImages = hover.inlineImages;
  }
  if (hover && Array.isArray(hover.inlineImageFormats)) {
    settings.hover.inlineImageFormats = hover.inlineImageFormats
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0);
  }
  const preview = obj.preview as Record<string, unknown> | undefined;
  if (preview && typeof preview.allowRemoteImages === 'boolean') {
    settings.preview.allowRemoteImages = preview.allowRemoteImages;
  }
}

const transport = new LspTransport(process.stdin, process.stdout, async (msg: JsonRpcRequest) => {
  const { id, method, params } = msg;

  try {
    switch (method) {
      case 'initialize': {
        const init = (params ?? {}) as InitializeParams;
        if (Array.isArray(init.workspaceFolders) && init.workspaceFolders.length > 0) {
          workspaceRoots = init.workspaceFolders.map((f) => f.uri);
        } else if (init.rootUri) {
          workspaceRoots = [init.rootUri];
        } else if (init.rootPath) {
          workspaceRoots = [init.rootPath];
        }
        mergeSettings(init.initializationOptions);

        if (id !== undefined) {
          transport.sendResponse(id, {
            capabilities: {
              textDocumentSync: 1, // Full document sync
              documentSymbolProvider: true,
              workspaceSymbolProvider: true,
              foldingRangeProvider: true,
              hoverProvider: true,
              codeActionProvider: true,
              executeCommandProvider: {
                commands: [
                  CMD_SAVE_ATTACHMENT,
                  CMD_GENERATE_DELIVERY_REPORT,
                  CMD_PREVIEW_IN_BROWSER,
                ],
              },
              completionProvider: {
                resolveProvider: false,
              },
            },
            serverInfo: {
              name: 'email-language-server',
              version: '0.4.2',
            },
          });
        }
        return;
      }

      case 'initialized':
        return;

      case 'workspace/didChangeConfiguration': {
        const cfg = params as { settings?: unknown } | undefined;
        mergeSettings(cfg?.settings);
        return;
      }

      case 'textDocument/didOpen': {
        const p = params as DidOpenParams;
        if (p?.textDocument?.uri) {
          documents.set(p.textDocument.uri, p.textDocument.text ?? '');
        }
        return;
      }

      case 'textDocument/didChange': {
        const p = params as DidChangeParams;
        if (p?.textDocument?.uri && Array.isArray(p.contentChanges) && p.contentChanges.length > 0) {
          documents.set(p.textDocument.uri, p.contentChanges[p.contentChanges.length - 1].text);
        }
        return;
      }

      case 'textDocument/didClose': {
        const p = params as DidCloseParams;
        if (p?.textDocument?.uri) {
          documents.delete(p.textDocument.uri);
        }
        return;
      }

      case 'textDocument/documentSymbol': {
        const p = params as TextDocumentParams;
        const text = p?.textDocument?.uri ? documents.get(p.textDocument.uri) : undefined;
        if (id !== undefined) {
          transport.sendResponse(id, text ? buildDocumentSymbols(text) : []);
        }
        return;
      }

      case 'textDocument/foldingRange': {
        const p = params as TextDocumentParams;
        const text = p?.textDocument?.uri ? documents.get(p.textDocument.uri) : undefined;
        if (id !== undefined) {
          transport.sendResponse(id, text ? buildFoldingRanges(text) : []);
        }
        return;
      }

      case 'textDocument/hover': {
        const p = params as TextDocumentPositionParams;
        if (id !== undefined) {
          if (!settings.hover.enabled) {
            transport.sendResponse(id, null);
            return;
          }
          const text = p?.textDocument?.uri ? documents.get(p.textDocument.uri) : undefined;
          const hover =
            text && p?.position
              ? buildDocumentHover(text, p.position, Date.now(), {
                  inlineImages: settings.hover.inlineImages,
                  inlineImageFormats: settings.hover.inlineImageFormats,
                })
              : null;
          transport.sendResponse(id, hover);
        }
        return;
      }

      case 'textDocument/codeAction': {
        const p = params as CodeActionParams;
        if (id !== undefined) {
          const uri = p?.textDocument?.uri;
          const text = uri ? documents.get(uri) : undefined;
          const actions =
            uri && text && p?.range ? buildCodeActions(uri, text, p.range) : [];
          transport.sendResponse(id, actions);
        }
        return;
      }

      case 'workspace/executeCommand': {
        const p = params as ExecuteCommandParams;
        const cmd = p?.command;
        const args = Array.isArray(p?.arguments) ? p.arguments : [];
        const uri = typeof args[0] === 'string' ? args[0] : '';
        const text = uri ? documents.get(uri) : undefined;

        if (cmd === CMD_SAVE_ATTACHMENT && uri && text) {
          const range = args[1] as Range | undefined;
          const result = await executeSaveAttachment(uri, text, range);
          transport.sendNotification('window/showMessage', {
            type: result.ok ? MessageType.Info : MessageType.Warning,
            message: result.message,
          });
          if (id !== undefined) {
            transport.sendResponse(id, result);
          }
          return;
        }

        if (cmd === CMD_GENERATE_DELIVERY_REPORT && uri && text) {
          const result = await executeGenerateDeliveryReport(uri, text);
          transport.sendNotification('window/showMessage', {
            type: result.ok ? MessageType.Info : MessageType.Warning,
            message: result.message,
          });
          if (result.ok && result.reportUri) {
            transport.sendRequest('window/showDocument', {
              uri: result.reportUri,
              external: false,
              takeFocus: true,
            });
          }
          if (id !== undefined) {
            transport.sendResponse(id, result);
          }
          return;
        }

        if (cmd === CMD_PREVIEW_IN_BROWSER && uri && text) {
          const result = await executePreviewInBrowser(uri, text, {
            allowRemoteImages: settings.preview.allowRemoteImages,
          });
          transport.sendNotification('window/showMessage', {
            type: MessageType.Info,
            message: result.message,
          });
          transport.sendRequest('window/showDocument', {
            uri: result.previewUri,
            external: true,
            takeFocus: true,
          });
          if (id !== undefined) {
            transport.sendResponse(id, result);
          }
          return;
        }

        if (id !== undefined) {
          transport.sendResponse(id, null);
        }
        return;
      }

      case 'workspace/symbol': {
        const p = (params ?? {}) as WorkspaceSymbolParams;
        const symbols = await findWorkspaceMessageIds(workspaceRoots, p.query ?? '');
        if (id !== undefined) {
          transport.sendResponse(id, symbols);
        }
        return;
      }

      case 'textDocument/completion': {
        if (id !== undefined) {
          transport.sendResponse(id, buildTemplateCompletions());
        }
        return;
      }

      case 'shutdown': {
        shutdownRequested = true;
        if (id !== undefined) {
          transport.sendResponse(id, null);
        }
        return;
      }

      case 'exit': {
        process.exit(shutdownRequested ? 0 : 1);
      }

      default: {
        if (id !== undefined) {
          transport.sendError(id, -32601, `Method not found: ${method}`);
        }
      }
    }
  } catch (err) {
    if (id !== undefined) {
      const message = err instanceof Error ? err.message : String(err);
      transport.sendError(id, -32603, message);
    }
  }
});

transport.start();
