"""Controlled safety boundaries only; these tests never claim native visibility."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock,patch
from early_tab_native import NativeKeyboardTabs,case_context


class KeyboardControlSafety(unittest.TestCase):
    def test_failed_initialization_closes_only_owned_display(self):
        window=Mock()
        with patch('early_tab_native.OwnedX11Window',return_value=window),patch.object(NativeKeyboardTabs,'initialize',side_effect=AssertionError('No lease')):
            with self.assertRaisesRegex(AssertionError,'No lease'):NativeKeyboardTabs(Mock(),Mock())
        window.close.assert_called_once_with()

    def test_final_close_guard_runs_after_focus_and_before_any_native_input(self):
        controller=object.__new__(NativeKeyboardTabs);order=[]
        controller.focus_owned=lambda:order.append('focus')or{}
        controller.keycode=lambda name:37 if name.startswith('Control')else 25
        controller.pressed=lambda code:False
        controller.xtst=Mock()
        def refuse():order.append('final-owned-tab-check');raise AssertionError('Original is now selected')
        with self.assertRaisesRegex(AssertionError,'Original is now selected'):controller.chord('w',before_input=refuse)
        self.assertEqual(order,['focus','final-owned-tab-check'])
        controller.xtst.XTestFakeKeyEvent.assert_not_called()

    def test_original_visible_prevents_blank_close(self):
        controller=object.__new__(NativeKeyboardTabs)
        controller.blank=SimpleNamespace(is_closed=lambda:False,_impl_obj=SimpleNamespace(_guid='owned-blank'),url='about:blank',evaluate=lambda _: {'state':'visible','hidden':False})
        controller.state=lambda *args,**kwargs:{'closeReady':True,'state':'owned-blank-pair'}
        controller.page=object();controller.base={'getter':'native-getter'}
        controller.visibility=lambda page:{'state':'visible','hidden':False,'getter':'native-getter','ownState':False,'ownHidden':False}
        with self.assertRaisesRegex(AssertionError,'Immediately before native Ctrl'):controller.close_ready()

    def test_unverified_blank_prevents_close_even_if_both_visibility_copies_look_eligible(self):
        controller=object.__new__(NativeKeyboardTabs)
        controller.blank=SimpleNamespace(is_closed=lambda:False,_impl_obj=SimpleNamespace(_guid='owned-blank'),url='about:blank')
        controller.state=lambda *args,**kwargs:{'closeReady':False,'state':'owned-blank-pair'}
        with self.assertRaisesRegex(AssertionError,'Final bridge check'):controller.close_ready()

    def test_persistent_initial_blank_is_not_closed_until_replacement_exists(self):
        actions=[]
        class Context:
            _impl_obj=SimpleNamespace(_guid='owned-default')
            def __init__(self):self.pages=[SimpleNamespace(url='about:blank')];self.pages[0].close=self.close_initial
            def new_page(self):
                actions.append('create-owned-replacement');page=object();self.pages.append(page);return page
            def close_initial(self):
                self.assert_two();actions.append('close-only-initial-blank');self.pages.pop(0)
            def assert_two(self):
                if len(self.pages)!=2:raise AssertionError('Would close last owned tab')
        context=Context();browser=SimpleNamespace(contexts=[context])
        bridge=SimpleNamespace(engine='firefox',headful=True,ready={'persistentDefaultContext':True,'defaultContextGuid':'owned-default'})
        actual,page=case_context(browser,bridge,viewport={'width':1280,'height':900})
        self.assertIs(actual,context);self.assertEqual(context.pages,[page]);self.assertEqual(actions,['create-owned-replacement','close-only-initial-blank'])

    def test_foreign_default_context_never_becomes_original(self):
        context=SimpleNamespace(_impl_obj=SimpleNamespace(_guid='foreign'))
        bridge=SimpleNamespace(engine='firefox',headful=True,ready={'persistentDefaultContext':True,'defaultContextGuid':'owned-default'})
        with self.assertRaisesRegex(AssertionError,'Persistent context GUID'):case_context(SimpleNamespace(contexts=[context]),bridge,viewport={})


if __name__=='__main__':unittest.main()
