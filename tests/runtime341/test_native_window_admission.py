"""Controlled X11 admission boundaries only; no browser/visibility qualification."""
import copy
import unittest

from early_tab_native import OwnedX11Window,select_owned_x11_window


class NativeWindowAdmission(unittest.TestCase):
    def setUp(self):
        self.page={'innerWidth':1280,'innerHeight':900,'outerWidth':1280,'outerHeight':985}
        self.root={'width':1280,'height':900}
        self.window={'window':123,'pid':50,'pidOwned':True,'mapState':2,'title':None,
            'windowClass':1,'overrideRedirect':False,'geometry':{'x':0,'y':0,'width':1280,'height':985}}
        helper={**copy.deepcopy(self.window),'window':124,'mapState':0,'geometry':{'x':0,'y':0,'width':1,'height':1}}
        self.inventory=[self.window,helper,{**copy.deepcopy(helper),'window':125}]

    def admit(self,inventory=None,**options):
        return select_owned_x11_window(self.inventory if inventory is None else inventory,
            'Universal HTML 3.41.0',self.page,self.root,**options)

    def test_blank_or_absent_title_needs_one_owned_normal_geometric_window(self):
        for title in (None,''):
            with self.subTest(title=title):
                self.window['title']=title
                selected,reason=self.admit()
                self.assertIs(selected,self.window)
                self.assertEqual(reason,'sole-owned-normal-window-with-empty-title')
                self.assertIs(selected['title'],title)

    def test_original_nonempty_title_remains_supported(self):
        self.window['title']='Universal HTML 3.41.0 — Firefox'
        self.assertEqual(self.admit()[1],'sole-owned-normal-window-with-original-title')

    def test_extra_visible_owned_window_is_ambiguous_even_if_only_one_title_matches(self):
        self.window['title']='Universal HTML 3.41.0'
        for title in (None,'','different window'):
            other={**copy.deepcopy(self.window),'window':999,'title':title}
            with self.subTest(title=title),self.assertRaises(AssertionError):
                self.admit(self.inventory+[other])

    def test_foreign_visible_window_is_never_selected(self):
        foreign={**copy.deepcopy(self.window),'window':999,'pid':999,'pidOwned':False}
        self.assertEqual(self.admit(self.inventory+[foreign])[0]['window'],123)
        with self.assertRaises(AssertionError):self.admit([foreign])

    def test_non_normal_unowned_unmapped_or_wrong_title_is_refused(self):
        for patch in ({'windowClass':2},{'overrideRedirect':True},{'pidOwned':False},
                      {'pidOwned':1},{'mapState':0},{'mapState':1},{'title':'another publisher'}, {'title':' '}):
            sample=copy.deepcopy(self.inventory);sample[0].update(patch)
            with self.subTest(patch=patch),self.assertRaises(AssertionError):self.admit(sample)

    def test_geometry_must_match_original_outer_contain_viewport_and_intersect_display(self):
        for patch in ({'width':1279},{'height':984},{'width':0},{'height':True},{'x':1280},{'y':900},
                      {'x':-1280},{'y':-985},{'width':None}):
            sample=copy.deepcopy(self.inventory);sample[0]['geometry'].update(patch)
            with self.subTest(patch=patch),self.assertRaises(AssertionError):self.admit(sample)
        for target,key,value in ((self.page,'innerWidth',1281),(self.page,'innerHeight',986),
                                 (self.page,'outerWidth',None),(self.root,'height',0)):
            old=target[key];target[key]=value
            try:
                with self.subTest(key=key,value=value),self.assertRaises(AssertionError):self.admit()
            finally:target[key]=old

    def test_restore_keeps_exact_original_identity_and_no_new_visible_owned_window(self):
        retained={'window':123,'pid':50}
        sample=copy.deepcopy(self.inventory);sample[0]['mapState']=0
        self.assertEqual(self.admit(sample,retained=retained,currently_hidden=True)[0]['window'],123)
        for patch in ({'pid':51},{'window':321},{'windowClass':2},{'mapState':1},{'mapState':2}):
            bad=copy.deepcopy(sample);bad[0].update(patch)
            with self.subTest(patch=patch),self.assertRaises(AssertionError):
                self.admit(bad,retained=retained,currently_hidden=True)
        other={**copy.deepcopy(self.window),'window':999}
        with self.assertRaises(AssertionError):self.admit(sample+[other],retained=retained,currently_hidden=True)

    def control(self,inventory):
        instance=OwnedX11Window.__new__(OwnedX11Window)
        instance.page=object();instance.window=123;instance.pid=50;instance.display=object()
        instance.expected_title='Universal HTML 3.41.0';instance.page_geometry=self.page;instance.root_geometry=self.root
        instance.proof={'window':123,'windowPid':50,'pageGuid':'page-original','pageUrl':'https://original.invalid/'}
        instance.bridge=type('Bridge',(),{'call':lambda *_:{'ownedPageCount':1,'pageGuid':'page-original','url':'https://original.invalid/'}})()
        instance.owned_pid=lambda _:True;instance.inventory=lambda:inventory
        calls=[]
        instance.lib=type('X11',(),{'XUnmapWindow':lambda *_:calls.append('unmap'),
            'XMapRaised':lambda *_:calls.append('map'),'XSync':lambda *_:calls.append('sync')})()
        return instance,calls

    def test_native_mutation_occurs_only_after_repeated_admission(self):
        instance,calls=self.control(self.inventory)
        proof=instance.set_hidden(True)
        self.assertEqual(calls,['unmap','sync']);self.assertIsNone(proof['title'])
        hidden=copy.deepcopy(self.inventory);hidden[0]['mapState']=0
        instance,calls=self.control(hidden);instance.set_hidden(False)
        self.assertEqual(calls,['map','sync'])

    def test_identity_loss_or_ambiguity_stops_before_any_x11_call(self):
        for fault in ('second-window','page-guid','page-url','multiple-pages','pid-ownership'):
            instance,calls=self.control(copy.deepcopy(self.inventory))
            if fault=='second-window':
                instance.inventory=lambda:self.inventory+[{**copy.deepcopy(self.window),'window':999}]
            elif fault=='pid-ownership':instance.owned_pid=lambda _:False
            else:
                response={'ownedPageCount':1,'pageGuid':'page-original','url':'https://original.invalid/'}
                response[{'page-guid':'pageGuid','page-url':'url','multiple-pages':'ownedPageCount'}[fault]]=2 if fault=='multiple-pages' else 'foreign'
                instance.bridge.call=lambda *_:response
            with self.subTest(fault=fault),self.assertRaises(AssertionError):instance.set_hidden(True)
            self.assertEqual(calls,[])


if __name__=='__main__':unittest.main()
