'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validate,checkAuthorRulesUnchanged}=require('./terminology');

test('host validates the same terminology contract and protects author rules',()=>{
    const term={preferred:'network',variants:['old'],author_rule:{enforced:true,roles:['manuscript'],forbidden:['old'],exceptions:['Official old']}};
    validate({terms:[]});validate({terms:[term]});
    for(const invalid of [{...term,variants:null},{...term,scope:null},{...term,author_rule:{enforced:true,roles:[],forbidden:['old']}},
        {...term,author_rule:{...term.author_rule,forbidden:['old\nname']}}])
        assert.throws(()=>validate({terms:[invalid]}));
    checkAuthorRulesUnchanged({terms:[term]},{terms:[{...term,variants:['new']} ]});
    assert.throws(()=>checkAuthorRulesUnchanged({terms:[term]},{terms:[{...term,author_rule:{...term.author_rule,enforced:false}}]}),/作者确认/);
    assert.throws(()=>checkAuthorRulesUnchanged({terms:[]},{terms:[term]}),/作者确认/);
});
