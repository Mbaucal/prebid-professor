"""Build a test candidate only. Input: unpacked Tessera release in release/, output: compat/."""
from pathlib import Path
from hashlib import sha256
import re
here=Path(__file__).resolve().parent
(here/'compat').mkdir(exist_ok=True)
keywords='''if (!source || typeof source !== "object" || Array.isArray(source)) return result;
            function basic(item) {
                return typeof item === "string" || typeof item === "number" || typeof item === "boolean";
            }
            ["category", "subcategory", "pageType", "articleId"].forEach(function(key) {
                try {
                    var value = source[key];
                    var items = (Array.isArray(value) ? value : [value]).filter(basic);
                    if (items.length) result[key] = key === "articleId" ? items.join(",") : Array.isArray(value) ? items : items[0];
                } catch (ignored) {}
            });
            try {
                var tags = source.articleTags;
                if (tags == null) tags = source.tags;
                if (tags != null && (Array.isArray(tags) || basic(tags))) {
                    var values = (Array.isArray(tags) ? tags : String(tags).split(",")).filter(basic).map(function(value) {
                        return String(value).trim();
                    }).filter(function(value) {
                        return value !== "";
                    });
                    if (values.length) result.articleTags = values;
                }
            } catch (ignored) {}
            return result;
        }
        '''
for f,h in [('ads.js','c0b739575bd565dfa9c0a3aa919b58d2dfda118fc774af7123b974213fba55ca'),('ads.min.js','8556446cc66a9c4f85ea18d386429c476dda9dcf3e57721c96509e9c53950169')]:
    raw=(here/'release'/f).read_bytes()
    assert sha256(raw).hexdigest()==h
    s=raw.decode('utf8')
    def fmt(z):
        if f=='ads.js':return z
        return re.sub(r'\s*([;,:(){}?=|&+<>!\[\]])\s*',r'\1',z)
    assert s.count('function keywords()')==s.count('function bucket(count)')==1
    i=s.index('if (!source ||' if f=='ads.js' else 'if(!source||',s.index('function keywords()'))
    j=s.index('function visible(node',i)
    assert 'Object.keys(source)' in s[i:j]
    s=s[:i]+fmt(keywords)+s[j:]
    # Only a provisional measurement for an immediate, fixed, overflow-hidden parent
    # whose CSS allows automatic size. Positive geometry checks stay mandatory.
    pattern=r'right\s*<=\s*left\s*\|\|\s*clipRight\s*<\s*clipLeft\s*\|\|\s*r.width\s*>\s*0\s*&&\s*clipRight\s*<=\s*clipLeft'
    assert len(re.findall(pattern,s))==1
    allow='(right <= left && (positive || !enabled || r.width !== 0 || parent !== node.parentElement || s.position !== "fixed" || s.overflowX !== "hidden" || parent.clientWidth !== 0 || !proof(parent).ok || (p.height <= 0 && !proof(parent, ["height", "block-size", "max-height", "max-block-size"]).ok))) || clipRight < clipLeft || r.width > 0 && clipRight <= clipLeft'
    s=re.sub(pattern,lambda m:fmt(allow),s)
    s='/* ALO QA v2 | Tessera 3.37.4 | separate articleTags and fixed-parent measurement */\n'+s
    (here/'compat'/f).write_bytes(s.encode())
    print(f,sha256(s.encode()).hexdigest())
