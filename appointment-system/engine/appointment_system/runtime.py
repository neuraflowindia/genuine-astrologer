"""Verify this whole contained copy once, then bind its own immutable identity.

`contained_release()` is the strict check every tool and entry used before version 2.0's switch: it
refuses a development build. Two callers may instead accept a development build under D-116's one
named relaxation (`development_hosting.py`): the hosted entries through `hosted_binding()` (rule 1)
and the operator tools on this computer (`tools/setup.py`, `tools/initialize_profiles.py`, the
installer) through `operator_release()` (rule 2). Every other caller keeps the strict check.
"""
from pathlib import Path
from functools import lru_cache


def _package_root():
    path=Path(__file__).absolute()
    if any(value.is_symlink() for value in (path,*path.parents)):
        raise ValueError('Contained package links are forbidden.')
    return path.parents[2]


def _bound_project(root,project_file):
    path=Path(project_file).absolute()
    if (path!=root.parent/'appointment-settings/project.json'
        or any(value.is_symlink() for value in (path,*path.parents))):
        raise ValueError('This package requires its own project settings.')
    return path


@lru_cache(maxsize=1)
def contained_release():
    root=_package_root()
    from tools.install.package import verify
    return root,verify(root)['content_digest']


@lru_cache(maxsize=4)
def _hosted(project_file,value,vercel,vercel_env):
    root=_package_root()
    path=_bound_project(root,project_file)
    from .development_hosting import NAME,DevelopmentHostingRefused,hosted_allowed,project_facts,refuse_sealed
    refuse_sealed(root,value is not None)
    development=value is not None
    if development:
        environment={NAME:value,'VERCEL':vercel,'VERCEL_ENV':vercel_env}
        if not hosted_allowed(root,project_facts(path),environment):
            raise DevelopmentHostingRefused('Development hosting does not match this installation or host.')
    from tools.install.package import verify
    return root,verify(root,development=development)['content_digest'],development


def hosted_binding(project_file,environment):
    """Rule 1 (development_hosting.py), once per process at load: (root, digest, development).

    Without `BOOKING_DEVELOPMENT_HOSTING` this is exactly the strict check. With it, a development build
    is accepted only on Vercel's production environment for the installation the value names; a sealed
    release, or any other installation, origin, host or environment, refuses (the entry then answers 503).
    """
    from .development_hosting import NAME
    return _hosted(str(Path(project_file).absolute()),environment.get(NAME),
                   environment.get('VERCEL'),environment.get('VERCEL_ENV'))


def hosted_release(project_file,environment):
    """The hosted entries' binding: (root, digest)."""
    return hosted_binding(project_file,environment)[:2]


def recheck_hosted(root,document,environment):
    """After the strict settings parser: the parsed installation must still be the one rule 1 accepted."""
    from .development_hosting import DevelopmentHostingRefused,hosted_allowed
    if not hosted_allowed(root,document,environment):
        raise DevelopmentHostingRefused('Development hosting does not match this installation.')


def operator_release(value,urls):
    """Rule 2 (development_hosting.py) for the set-up tool: (root, digest).

    `value` is the process environment's `BOOKING_DEVELOPMENT_HOSTING` (None when absent: the strict
    check, as before); `urls` are every connection string the tool will open.
    """
    if value is None:
        return contained_release()
    root=_package_root()
    from .development_hosting import operator_development
    operator_development(root,root.parent/'appointment-settings/project.json',value,urls)
    from tools.install.package import verify
    return root,verify(root,development=True)['content_digest']


def recheck_operator(value,document,urls):
    """After the strict settings parser, for rule 2: nothing to do without the value."""
    if value is None:
        return
    from .development_hosting import DevelopmentHostingRefused,operator_allowed
    if not operator_allowed(_package_root(),document,value,urls):
        raise DevelopmentHostingRefused('Development hosting does not match this installation.')


def create_application(project_file,environment):
    root,digest,development=hosted_binding(project_file,environment)
    path=_bound_project(root,project_file)
    from .configuration import load
    document=load(path).installation.document
    if development:recheck_hosted(root,document,environment)
    # The page-clearing call (S16) of this process: after each committed change of the public read.
    from . import site_purge
    site_purge.configure(environment)
    # Provider modules are imported only after the process identity is bound.
    from .hosting import create_hosted_application
    application=create_hosted_application(environment,release_digest=digest,development_hosting=development)
    return site_purge.after_response(application)
