"""F-5 (2.0.0-rc.2's full test run, closed in 2.0.0-rc.3): `runtime.py` refuses a copy of the package reached through a
link, whichever part of the path is the link, before anything is verified. No database, no connection."""
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest import mock

from appointment_system import runtime


class LinkedPackage(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='runtime-links-')
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name).resolve()
        self.real = self.folder / 'website/appointment-system/engine/appointment_system/runtime.py'
        self.real.parent.mkdir(parents=True)
        shutil.copyfile(runtime.__file__, self.real)

        for cached in (runtime.contained_release, runtime._hosted):
            cached.cache_clear()
            self.addCleanup(cached.cache_clear)

    def loaded_from(self, path):
        """The release's own module as Python would have loaded it from `path` (its `__file__`)."""
        return mock.patch.object(runtime, '__file__', str(path))

    def test_a_real_copy_knows_its_own_root(self):
        with self.loaded_from(self.real):
            self.assertEqual(runtime._package_root(), self.folder / 'website/appointment-system')

    def test_a_linked_folder_or_file_is_refused_before_anything_is_verified(self):
        website = self.folder / 'linked-website'
        website.symlink_to(self.folder / 'website', target_is_directory=True)
        package = self.folder / 'linked-package'
        package.symlink_to(self.folder / 'website/appointment-system', target_is_directory=True)
        file = self.real.with_name('linked.py')
        file.symlink_to(self.real)
        relative = Path('engine/appointment_system/runtime.py')
        for name, path in {'a folder above the package': website / 'appointment-system' / relative,
                           'the package folder': package / relative, 'the file itself': file}.items():
            with self.subTest(link=name), self.loaded_from(path), mock.patch('tools.install.package.verify') as verify:
                for call in (runtime._package_root, runtime.contained_release,
                             lambda: runtime.operator_release({}),
                             lambda: runtime.hosted_release(self.folder / 'website/appointment-settings/project.json', {})):
                    with self.assertRaisesRegex(ValueError, 'Contained package links are forbidden'):
                        call()
                verify.assert_not_called()

    def test_project_settings_reached_through_a_link_or_from_elsewhere_are_refused(self):
        root = self.folder / 'website/appointment-system'
        settings = self.folder / 'website/appointment-settings'
        settings.mkdir()
        (settings / 'project.json').write_text('{}')
        self.assertEqual(runtime._bound_project(root, settings / 'project.json'), settings / 'project.json')
        with self.assertRaisesRegex(ValueError, 'its own project settings'):
            runtime._bound_project(root, self.folder / 'elsewhere/project.json')
        (settings / 'project.json').rename(settings / 'moved.json')
        (settings / 'project.json').symlink_to(settings / 'moved.json')
        with self.assertRaisesRegex(ValueError, 'its own project settings'):
            runtime._bound_project(root, settings / 'project.json')


if __name__ == '__main__':
    unittest.main()
