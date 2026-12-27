"""Make a separate local Bizportal test candidate from an unpacked approved 3.37.4 draft.
Requires Python 3.9 and Node.js for static syntax checks. Does not change the source.
Usage: python3 build.py release compat --branding
Omit --branding for a targeting-only candidate.
"""
from __future__ import annotations
from pathlib import Path
from hashlib import sha256
import argparse, json, re, subprocess

# Only the two verified keyword readers from 3.37.4 are supported. Refuse different versions.
READERS = {
    'ads.js': 'f4532d3e127c056d61a6c4bc4909636b3a1605bae25bb5fe6c24a81a2572c97c',
    'ads.min.js': '94e8b4884f7bb7d6663205f9ec2638804edd88ee002d5eb65e2e1613801a82cf'
}
READINESS = {
    'ads.js': 'a87ca223ef994bdc55bd955b92bc45b13ae1210afb8d690a0e03c0d67e2541c7',
    'ads.min.js': '48c17fcf06fd52e0dfefae8e2625fa6948df82d285c94beaecadbe6371f1ea98'
}

# The ALO QA v2 provisional measurement is restricted here to the two Bizportal
# positions. All positive-geometry checks before a request remain mandatory.
ORIGINAL = 'right <= left || clipRight < clipLeft || r.width > 0 && clipRight <= clipLeft'
MEASURE = ('(right <= left && (positive || !enabled || (id !== "Branding_Left" && id !== "Branding_Right")'
           ' || r.width !== 0 || parent !== node.parentElement || s.position !== "fixed"'
           ' || s.overflowX !== "hidden" || parent.clientWidth !== 0 || !proof(parent).ok'
           ' || (p.height <= 0 && !proof(parent, ["height", "block-size", "max-height", "max-block-size"]).ok)))'
           ' || clipRight < clipLeft || r.width > 0 && clipRight <= clipLeft')

def fixed_parent(name, text):
    start = text.index('function reason(node,')
    end = text.index('function ', start+1)
    block = text[start:end]
    require(digest(block.encode()) == READINESS[name], 'Different container checks, review manually')
    fmt = lambda s: s if name == 'ads.js' else re.sub(r'\s+', '', s)
    require(block.count(fmt(ORIGINAL)) == 1, 'Expected a single clipping condition')
    return text[:start] + block.replace(fmt(ORIGINAL),fmt(MEASURE)) + text[end:]

# Bizportal preserves a comma inside one already-split array item. The secondary
# field is read only when the primary field is null or undefined.
TAG_READER = '''try {
                var tags = source.articleTags;
                if (tags == null) tags = source.tags;
                if (tags != null) {
                    var parts = Array.isArray(tags) ? tags : String(tags).split(",");
                    var cleaned = [];
                    for (var index = 0; index < parts.length; index++) {
                        var tag = String(parts[index]).trim();
                        if (tag !== "") cleaned.push(tag);
                    }
                    if (cleaned.length) result.articleTags = cleaned;
                }
            } catch (ignored) {}'''
TAG_READER_MIN = ('try{var tags=source.articleTags;if(tags==null)tags=source.tags;'
                  'if(tags!=null){var parts=Array.isArray(tags)?tags:String(tags).split(","),cleaned=[];'
                  'for(var index=0;index<parts.length;index++){var tag=String(parts[index]).trim();'
                  'if(tag!=="")cleaned.push(tag)}if(cleaned.length)result.articleTags=cleaned}}catch(ignored){}')

def require(ok, why):
    if not ok:
        raise ValueError(why)

def digest(b):
    return sha256(b).hexdigest()

def patch(name, raw, branding=False):
    text = raw.decode('utf-8')
    require(text.count('function keywords()') == 1, 'Expected a single publisher keyword reader')
    i = text.index('function keywords()')
    j = text.index('function visible(node', i)
    function = text[i:j]
    require(digest(function.encode()) == READERS[name], 'Different keyword reader, review its behavior manually')
    if name == 'ads.js':
        full = 'Object.keys(source)'
        keep = '[ "category", "subcategory", "pageType", "articleId" ]'
        needle = '(key === "articleId" || key === "articleTags")'
        article_id = 'key === "articleId"'
        end = 'return result;\n        }'
        addition = TAG_READER + '\n            '
    else:
        full = 'Object.keys(source)'
        keep = '["category","subcategory","pageType","articleId"]'
        needle = '(key==="articleId"||key==="articleTags")'
        article_id = 'key==="articleId"'
        end = 'return result}'
        addition = TAG_READER_MIN
    for key in (full, needle, end):
        require(function.count(key) == 1, 'Expected one keyword anchor')
    changed = function.replace(full, keep).replace(needle, article_id).replace(end, addition + end)
    text = text[:i] + changed + text[j:]
    if branding:
        text = fixed_parent(name, text)
    edited = text.encode()
    subprocess.run(['node', '--check', '-'], input=edited, check=True)
    return edited

def generate(release, output, branding=False):
    release, output = release.resolve(), output.resolve()
    require(output != release and release not in output.parents and output not in release.parents, 'Use a separate directory outside the source')
    manifest = json.loads((release/'manifest.json').read_bytes())
    config = json.loads((release/'config.json').read_bytes())
    require(manifest['runtime']['runtimeVersion'] == '3.37.4' and manifest['releaseId'] == config['version'], 'Unexpected release')
    require(manifest['status'] == 'draft' and config['core']['gamPath'] == '/21952471017/Bizportal.rs/', 'Expected a Bizportal.rs draft')
    require(config['enablePrebid'] is False and manifest['prebidEnabled'] is False and config['demandMode'] == 'gam-adx-only', 'Expected AdX only')
    require(config['publisherCompatibility']['enabled'] and config['publisherCompatibility']['keywordSource'] == 'global-binding', 'Check publisher integration')
    for name in ['config.json', *READERS]:
        require(digest((release/name).read_bytes()) == manifest['files'][name]['sha256'], 'Incorrect source hash for ' + name)
    outputs = {name:patch(name,(release/name).read_bytes(),branding) for name in READERS}
    report = {
        'scope': 'Local Bizportal candidate. Original adsKeywords allowlist and articleTags behavior.'
                 + (' Optional zero-width measurement only for Branding_Left and Branding_Right.' if branding else ''),
        'branding': branding,
        'sourceRelease': manifest['releaseId'],
        'sourceSHA256': {name:manifest['files'][name]['sha256'] for name in READERS},
        'candidateSHA256': {name:digest(data) for name,data in outputs.items()},
    }
    outputs['build.json'] = (json.dumps(report,indent=2)+'\n').encode()
    output.mkdir(parents=True,exist_ok=True)
    for name,data in outputs.items():
        path = output/name
        require(not path.is_symlink() and (not path.exists() or path.read_bytes()==data), 'Output already exists with different content. Choose a new location.')
    for name,data in outputs.items():
        path=output/name
        if not path.exists():
            with path.open('xb') as dest:
                dest.write(data)
    print(json.dumps(report,indent=2))

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('release',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--branding',action='store_true',help='Allow provisional measurement of the two fixed side containers')
    args=parser.parse_args()
    generate(args.release,args.output,args.branding)
