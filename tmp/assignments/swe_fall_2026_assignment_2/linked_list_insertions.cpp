#include <iostream>
#include <initializer_list>

using namespace std;

struct Node {
    int data;
    Node* next;

    explicit Node(int value) : data(value), next(nullptr) {}
};

class SinglyLinkedList {
private:
    Node* head;

public:
    SinglyLinkedList() : head(nullptr) {}

    ~SinglyLinkedList() {
        clear();
    }

    void clear() {
        while (head != nullptr) {
            Node* nodeToDelete = head;
            head = head->next;
            delete nodeToDelete;
        }
    }

    void insertAtBeginning(int value) {
        Node* newNode = new Node(value);
        newNode->next = head;
        head = newNode;
    }

    void insertAtEnd(int value) {
        Node* newNode = new Node(value);

        if (head == nullptr) {
            head = newNode;
            return;
        }

        Node* current = head;
        while (current->next != nullptr) {
            current = current->next;
        }
        current->next = newNode;
    }

    bool insertAfter(int target, int value) {
        Node* current = head;

        while (current != nullptr && current->data != target) {
            current = current->next;
        }

        if (current == nullptr) {
            return false;
        }

        Node* newNode = new Node(value);
        newNode->next = current->next;
        current->next = newNode;
        return true;
    }

    void print() const {
        Node* current = head;

        while (current != nullptr) {
            cout << current->data << " -> ";
            current = current->next;
        }
        cout << "NULL\n";
    }
};

SinglyLinkedList* buildOriginalList() {
    auto* list = new SinglyLinkedList();
    const int values[] = {56, 76, 43, 6, 234, 87, 34};

    for (int value : values) {
        list->insertAtEnd(value);
    }
    return list;
}

int main() {
    SinglyLinkedList* original = buildOriginalList();
    cout << "Original list:             ";
    original->print();

    SinglyLinkedList* beginningCase = buildOriginalList();
    beginningCase->insertAtBeginning(89);
    cout << "Insert 89 at beginning:    ";
    beginningCase->print();

    SinglyLinkedList* middleCase = buildOriginalList();
    middleCase->insertAfter(43, 89);
    cout << "Insert 89 after 43:        ";
    middleCase->print();

    SinglyLinkedList* endCase = buildOriginalList();
    endCase->insertAtEnd(89);
    cout << "Insert 89 at end:          ";
    endCase->print();

    delete original;
    delete beginningCase;
    delete middleCase;
    delete endCase;

    return 0;
}
