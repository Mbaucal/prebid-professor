import { parse } from 'acorn';
import { compileRuntime3371 } from '../runtime-3371/compiler.mjs';
import { compilationInput3374 } from './snapshot.mjs';
import { createContainerRecovery } from './browser-container.mjs';
import { createLayoutReadiness } from './browser-layout.mjs';
export { idempotentStickyStyles } from '../runtime-3371/compiler.mjs';
function walk(node, visit, parent = null) {
    if (!node || typeof node !== 'object')
        return;
    if (node.type && visit(node, parent) === false)
        return;
    for (const child of Object.values(node)) {
        if (Array.isArray(child))
            child.forEach(item => walk(item, visit, node));
        else if (child && typeof child === 'object')
            walk(child, visit, node);
    }
}
const literal = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
export function compileRuntime3374(input) {
    if (input.core?.generatorProfileId !== 'ad-runtime-3.37.4')
        throw Error('Select Container recovery 3.37.4.');
    const previous = compileRuntime3371(compilationInput3374(input)), source = previous.adsJs, edits = [];
    const configuredLazy = Object.keys(input.lazyRules || {}).length > 0;
    const counts = { metadata: 0, factory: 0, visible: 0, prefer: 0, first: 0, scan: 0, hold: 0, select: 0, start: 0, elements: 0, requestable: 0, close: 0, stop: 0, inspect: 0, publisher: 0, init: 0, initSelection: 0, wrappers: 0, defaults: 0, mapping: 0, sizes: 0, reporting: 0, dispatch: 0, lazyDispatch: 0, render: 0, gateRenderState: 0, gateRequestState: 0, gateTimeRead: 0, gateTimeWrite: 0 };
    const insert = (at, text) => edits.push({ start: at, end: at, text });
    const replace = (node, text) => edits.push({ start: node.start, end: node.end, text });
    walk(parse(source, { ecmaVersion: 2015 }), (node, parent) => {
        if (node.type === 'CallExpression' && node.callee.name === 'initializeAdRuntimeMetadata') {
            const profile = node.arguments[1]?.elements?.[3];
            if (profile?.value !== 'ad-runtime-3.37.1')
                throw Error('Container recovery 3.37.4 metadata boundary changed.');
            replace(profile, '"ad-runtime-3.37.4"');
            counts.metadata++;
        }
        if (node.type === 'FunctionDeclaration' && node.id.name === 'createPublisherIntegration') {
            counts.factory++;
            insert(node.start, createContainerRecovery.toString() + '\n' + createLayoutReadiness.toString() + '\n');
            walk(node, child => {
                if (child.type === 'FunctionDeclaration' && child.id.name === 'visible') {
                    replace(child, 'function visible(node,code){return _adContainerRecovery.visible(node,code);}');
                    counts.visible++;
                    return false;
                }
                if (child.type === 'FunctionDeclaration' && child.id.name === 'requestable') {
                    replace(child, `function requestable(slot){
            if(stopped)return false;
            _adContainerRecovery.prepare();scan(false);
            var code=slotCode(slot),record=records[code];
            if(!current(slot)){_adContainerRecovery.wake();return false;}
            return !owns(code)||!!(record&&visible(record.outer,code)&&hooks.sizes(code));
          }`);
                    counts.requestable++;
                    return false;
                }
                if (child.type === 'FunctionDeclaration' && child.id.name === 'scan') {
                    insert(child.body.start + 1, '\n_adContainerRecovery.prepare();\n');
                    counts.scan++;
                }
                if (child.type === 'FunctionDeclaration' && child.id.name === 'close') {
                    insert(child.body.end - 1, '\n_adContainerRecovery.close(code);\n');
                    counts.close++;
                }
                if (child.type === 'FunctionDeclaration' && child.id.name === 'start') {
                    const guard = child.body.body[0];
                    if (guard?.type !== 'IfStatement' || source.slice(guard.test.start, guard.test.end).replace(/\s/g, '') !== '!settings.enabled')
                        throw Error('Container recovery start boundary changed.');
                    replace(guard, 'if(stopped)return;');
                    counts.start++;
                }
                if (child.type === 'VariableDeclaration' && child.declarations.some(d => d.id.name === 'visibleList')) {
                    insert(child.end, '\nvisibleList=_adContainerRecovery.prefer(visibleList);\n');
                    counts.prefer++;
                }
                if (child.type === 'VariableDeclaration' && child.declarations.some(d => d.id.name === 'selection')) {
                    insert(child.end, '\nif(record&&!selection.node&&_adContainerRecovery.hold(record.outer,code))selection={node:record.outer,duplicate:record.host!==record.outer};\n');
                    counts.hold++;
                }
                if (child.type === 'IfStatement' && child.test.name === 'record' && child.consequent.type === 'ExpressionStatement' && child.consequent.expression.callee?.property?.name === 'push') {
                    insert(child.start, '_adContainerRecovery.select(code,record?record.outer:null);\n');
                    counts.select++;
                }
                if (child.type === 'LogicalExpression' && source.slice(child.start, child.end).replace(/\s/g, '') === 'settings.enabled&&owns(code)') {
                    replace(child, 'owns(code)');
                    counts.elements++;
                    return false;
                }
                if (child.type === 'Property' && (child.key.name ?? child.key.value) === 'node' && source.slice(child.value.start, child.value.end).replace(/\s/g, '') === 'list[0]||null') {
                    replace(child.value, 'visible(list[0],code)?list[0]:null');
                    counts.first++;
                }
                if (child.type === 'Property' && (child.key.name ?? child.key.value) === 'version' && child.value.value === '3.37.1') {
                    replace(child.value, '"3.37.4"');
                    counts.inspect++;
                }
                if (child.type === 'Property' && (child.key.name ?? child.key.value) === 'stop' && child.value.type === 'FunctionExpression') {
                    insert(child.value.body.start + 1, '\n_adContainerRecovery.stop();_adLayoutReadiness.stop();window.removeEventListener("pagehide",adContainerPagehide);\n');
                    counts.stop++;
                }
            });
            return false;
        }
        if (node.type === 'VariableDeclaration' && node.declarations.some(d => d.id.name === '_adPublisher')) {
            counts.publisher++;
            insert(node.start, `
        var adContainerNativeStates=new WeakMap(),adContainerNativeCalls=new WeakMap();
        function adContainerGateState(slot){var state=adContainerNativeStates.get(slot);if(!state){state={};adContainerNativeStates.set(slot,state);}return state;}
        function adContainerPagehide(event){if(!event.persisted)_adPublisher.stop();}
        function adContainerWake(){
          if(!_adInitialScanDone)return;
          defineAllSlots();
          ${configuredLazy ? 'if(AD_LAZY_STARTED)adWireConfiguredLazy();' : ''}
          if(AD_VIEWPORT_INITIAL_LISTENER&&AD_VIEWPORT_INITIAL_LISTENER.resume)AD_VIEWPORT_INITIAL_LISTENER.resume();
        }
        function adContainerSticky(id){return typeof STICKY_TARGET_ID!=='undefined'&&id===STICKY_TARGET_ID;}
        var _adContainerRecovery=createContainerRecovery(window,${literal({ ...input.containerRecovery, duplicateDomIds: input.publisherCompatibility.duplicateDomIds, legacySelector: input.options.adContainerSelector })},${literal(input.publisherBindings)},{
          sticky:adContainerSticky,
          registered:function(id){return !!(window.adSlots&&window.adSlots[id]&&_adPublisher.current(window.adSlots[id]));},
          closed:function(id){return adContainerSticky(id)&&typeof _sticky!=='undefined'&&_sticky.closed;},
          eligible:function(id){var cfg=baseUnitConfigById(id);if(!cfg)return false;var setting=AD_CONDITIONAL_UNITS[id];if(setting){if(setting.usesGeo&&!AD_GEO_STATE.settled)return false;var decision=AD_CONDITIONAL_DECISIONS[id];if(!decision){var selected=adGeoSelect(setting);decision={map:selected&&selected.sizeMapKey||cfg.sizeMapName,prebidMap:selected&&selected.sizeMapKey||cfg.prebidSizeConfigName,disabled:!!selected&&selected.slotAction==='disable'};AD_CONDITIONAL_DECISIONS[id]=decision;}if(decision.disabled)return false;cfg.sizeMapName=decision.map;}var sizes=cfg.sizeMapName?sizesFromSizeMapName(cfg.sizeMapName):cfg.sizes;return sizes==null||sizes==='fluid'||Array.isArray(sizes)&&sizes.length>0;},
          wake:adContainerWake
        });
      `);
            insert(node.end, `
        var _adLayoutReadiness=createLayoutReadiness(window,${literal({ bindings: Object.values(input.publisherBindings), policies: input.layoutPolicies })},{
          outer:function(id){return _adPublisher.presentation(id);},element:function(id){return _adPublisher.element(id);},
          code:function(slot){return _adPublisher.slotCode(slot);},current:function(slot){return _adPublisher.current(slot);},
          sticky:adContainerSticky,publisherRequestable:function(slot){return _adPublisher.requestable(slot);},
          config:function(id){return getUnitConfigById(id);},currentSizes:function(name){return sizesFromSizeMapName(name);},rows:function(name){return SIZE_MAPS_RAW&&SIZE_MAPS_RAW[name];},
          defer:function(slot){var id=_adPublisher.slotCode(slot);if(!_adPublisher.current(slot)||_adLastRefreshSentAt[id]!=null)return;_adInitialStarted.delete(slot);if(slot.__AD_PUBLISHER_LAZY_STOP)slot.__AD_PUBLISHER_LAZY_STOP();delete slot.__AD_PUBLISHER_LAZY_STOP;delete slot.__AD_LAZY_WIRED;delete slot.__AD_INITIAL_ATF;},
          wake:adContainerWake
        });
        window.__AD_CONTAINER_READINESS={inspect:_adContainerRecovery.inspect};
        window.__AD_LAYOUT_READINESS={inspect:_adLayoutReadiness.inspect};
        window.addEventListener('pagehide',adContainerPagehide);
      `);
        }
        if (node.type === 'FunctionDeclaration' && node.id.name === 'init') {
            counts.init++;
            insert(node.body.start + 1, '\n_adContainerRecovery.start();_adLayoutReadiness.start();\n');
            walk(node, child => {
                if (child.type === 'IfStatement' && source.slice(child.test.start, child.test.end).replace(/\s/g, '') === 'AD_PUBLISHER_SETTINGS.enabled' && source.slice(child.consequent.start, child.consequent.end).includes('_adPublisher.start()')) {
                    replace(child, source.slice(child.consequent.start + 1, child.consequent.end - 1));
                    counts.initSelection++;
                }
            });
            return false;
        }
        if (node.type === 'FunctionDeclaration' && node.id.name === 'adViewportInstallInitialResume')
            insert(node.body.end - 1, '\nstate.resume=schedule;\n');
        if (node.type === 'FunctionDeclaration' && node.id.name === 'wrapGPT') {
            walk(node, child => {
                if (child.type === 'CallExpression' && child.callee.property?.name === 'addEventListener' && child.arguments[0]?.value === 'slotRenderEnded') {
                    const callback = child.arguments[1]?.arguments?.[0];
                    if (callback?.type === 'FunctionExpression' && callback.params[0]?.name === 'e') {
                        walk(callback, entry => {
                            if (entry.type === 'VariableDeclarator' && entry.id.name === 'st' && source.slice(entry.init.start, entry.init.end).includes('S[id]')) {
                                replace(entry.init, 'adContainerGateState(e.slot)');
                                counts.gateRenderState++;
                            }
                        });
                    }
                }
                if (child.type === 'AssignmentExpression' && child.left.object?.name === 'pa' && child.left.property?.name === 'refresh' && child.right.type === 'FunctionExpression') {
                    walk(child.right, (entry, owner) => {
                        if (entry.type === 'VariableDeclarator' && entry.id.name === 'st' && source.slice(entry.init.start, entry.init.end).includes('S[id]')) {
                            replace(entry.init, 'adContainerGateState(s)');
                            counts.gateRequestState++;
                            return false;
                        }
                        if (entry.type === 'AssignmentExpression' && entry.left.object?.name === 'lastCallAt') {
                            replace(entry, 'adContainerNativeCalls.set(s,' + source.slice(entry.right.start, entry.right.end) + ')');
                            counts.gateTimeWrite++;
                            return false;
                        }
                        if (entry.type === 'MemberExpression' && entry.object.name === 'lastCallAt') {
                            replace(entry, 'adContainerNativeCalls.get(s)');
                            counts.gateTimeRead++;
                            return false;
                        }
                    });
                }
            });
        }
        if (node.type === 'FunctionDeclaration' && node.id.name === 'slotHasCurrentViewportSizes') {
            counts.sizes++;
            insert(node.body.start + 1, '\nif(!_adLayoutReadiness.has(code))return false;\n');
        }
        if (node.type === 'FunctionDeclaration' && node.id.name === 'adWireConfiguredLazy') {
            walk(node, child => {
                if (child.type === 'IfStatement' && !child.alternate && child.consequent.type === 'ExpressionStatement' && child.consequent.expression.callee?.object?.name === '_adReady' && child.consequent.expression.callee?.property?.name === 'dispatch') {
                    counts.lazyDispatch++;
                    insert(child.consequent.end, ' else if(window.adSlots[code]===slot)_adLayoutReadiness.defer(slot);');
                }
            });
            return false;
        }
        if (node.type === 'FunctionDeclaration' && node.id.name === 'defineAllSlots') {
            walk(node, child => {
                if (child.type === 'AssignmentExpression' && child.left.name === 'wrappers' && child.right.type === 'ConditionalExpression') {
                    replace(child.right, '_adPublisher.containers()');
                    counts.wrappers++;
                }
                if (child.type === 'IfStatement' && source.slice(child.test.start, child.test.end).replace(/\s/g, '') === 'Array.isArray(gptSizes)&&!gptSizes.length') {
                    insert(child.start, 'gptSizes=_adLayoutReadiness.filter(id,gptSizes);\n');
                    counts.defaults++;
                }
                if (child.type === 'CallExpression' && child.callee.property?.name === 'defineSizeMapping') {
                    const arg = child.arguments[0];
                    replace(arg, '_adLayoutReadiness.mapping(id,cfg.sizeMapName,' + source.slice(arg.start, arg.end) + ')');
                    counts.mapping++;
                }
            });
            return false;
        }
        if (node.type === 'AssignmentExpression' && node.right.type === 'CallExpression' && node.right.callee.property?.name === 'filter' && node.right.arguments[0]?.object?.name === '_adPublisher' && node.right.arguments[0]?.property?.name === 'requestable') {
            if (node.left.name === 'list')
                counts.reporting++;
            else if (node.left.name === 'allow')
                counts.dispatch++;
            else
                throw Error('Container recovery native request boundary changed.');
            replace(node.right.arguments[0], '_adLayoutReadiness.requestable');
        }
        if (node.type === 'CallExpression' && node.callee.property?.name === 'addEventListener' && node.arguments[0]?.value === 'slotRenderEnded' && node.arguments[1]?.callee?.object?.name === '_adPublisher') {
            const callback = node.arguments[1].arguments[0];
            if (callback?.type === 'FunctionExpression' && callback.params[0]?.name === 'ev') {
                counts.render++;
                insert(callback.body.start + 1, '\n_adLayoutReadiness.rendered(ev);\n');
            }
        }
    });
    for (const [name, count] of Object.entries(counts)) {
        const expected = name === 'elements' || name === 'gateTimeRead' ? 2 : name === 'lazyDispatch' && !configuredLazy ? 0 : 1;
        if (count !== expected)
            throw Error('Container recovery 3.37.4 ' + name + ' boundary changed (' + count + ').');
    }
    let end = 0, adsJs = '';
    for (const edit of edits.sort((a, b) => a.start - b.start)) {
        if (edit.start < end)
            throw Error('Container recovery compiler edits overlap.');
        adsJs += source.slice(end, edit.start) + edit.text;
        end = edit.end;
    }
    adsJs += source.slice(end);
    parse(adsJs, { ecmaVersion: 2015 });
    return { ...previous, adsJs, adsMinJs: adsJs, patches: [...previous.patches, '3.37.4: per-element conservative empty-host recovery and native request validation apply to every configured publisher', '3.37.4: optional structural layout policies preserve publisher ownership without identity-based activation'] };
}
