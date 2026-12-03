import unittest
from app.intake import ManifestError, validate_manifest


def item(i, size=1):
    return dict(key=str(i), name="합성.txt", size=size, sha256="a"*64)


class ManifestTests(unittest.TestCase):
    def test_inclusive_limits(self):
        for items in ([item(i) for i in range(200)], [item(i, 200_000_000) for i in range(5)]):
            self.assertEqual(items, validate_manifest(items))

    def test_over_limits(self):
        for items in ([item(i) for i in range(201)], [item(0,200_000_001)],
                      [item(i,200_000_000) for i in range(5)]+[item(5)]):
            with self.assertRaises(ManifestError) as error:
                validate_manifest(items)
            self.assertEqual(413, error.exception.status)

    def test_conflicting_file_key(self):
        with self.assertRaises(ManifestError) as error:
            validate_manifest([item(1),item(1,2)])
        self.assertEqual(409,error.exception.status)

    def test_malformed_metadata(self):
        for data in ([], [item(1,True)], [item(1,-1)], [dict(item(1),sha256="bad")],
                     [dict(item(1),name="../outside")]):
            with self.assertRaises(ManifestError):
                validate_manifest(data)

    def test_relative_path_stays_inside_selected_root(self):
        for path in ("../합성.txt","/합성.txt","폴더/../합성.txt","C:/합성.txt","다른.txt"):
            with self.assertRaises(ManifestError): validate_manifest([dict(item(1),path=path)])
        valid=dict(item(1),path="폴더/안/합성.txt")
        self.assertEqual(validate_manifest([valid]),[valid])
