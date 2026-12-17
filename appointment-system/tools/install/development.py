"""Keep a version under construction sealed as a development build that nothing installs or hosts.

A development build is named like 2.0.0-dev.1. `verify()` refuses it unless the caller asks for a
development check: the migration, hand-over and recovery commands verify through
`runtime.contained_release()`, and the worker and monitor preparation verify strictly. This local
tool and the tests accept it, and so, for one named installation only, does D-116's relaxation
(`appointment_system/development_hosting.py`, the value `BOOKING_DEVELOPMENT_HOSTING`): the hosted
entries (rule 1) and the set-up tools, the installer and the hosting preparation and export (rule 2)
accept it while that value matches, and refuse it as before without it. Reseal after every change,
before tests and before each commit.
"""
from pathlib import Path
import json,re
from .package import DEVELOPMENT,MANIFEST,PackageError,_pairs,build,verify

RELEASE='2.0.0-dev.1'


def seal(root,*,replacing=None):
    """Write a fresh development seal; a sealed release is replaced only when named exactly."""
    path=Path(root)/MANIFEST
    if path.is_symlink() or not path.is_file() or path.stat().st_size>1024*1024:raise PackageError('Release manifest is required.')
    try:current=json.loads(path.read_text(),object_pairs_hook=_pairs)['release']
    except (ValueError,TypeError,KeyError,UnicodeError,RecursionError) as error:raise PackageError('Invalid release manifest.') from error
    if not (type(current) is str and re.fullmatch(DEVELOPMENT,current)) and (replacing is None or current!=replacing):
        raise PackageError('Only a development build is resealed; name the sealed release it replaces.')
    build(root,release=RELEASE)
    return check(root)


def check(root):
    return verify(root,development=True)


def main(arguments=None):
    import argparse
    parser=argparse.ArgumentParser(description='Reseal or check a local development build. Nothing is installed or hosted.')
    parser.add_argument('action',choices=('seal','check'))
    parser.add_argument('root',type=Path,nargs='?',default=Path(__file__).absolute().parents[2])
    parser.add_argument('--replacing',help='seal only: the exact sealed release this development build replaces')
    options=parser.parse_args(arguments)
    if options.replacing is not None and options.action!='seal':parser.error('--replacing applies to seal only.')
    result=seal(options.root,replacing=options.replacing) if options.action=='seal' else check(options.root)
    print(json.dumps({key:value for key,value in result.items() if key!='files'},sort_keys=True))


if __name__=='__main__':
    main()
